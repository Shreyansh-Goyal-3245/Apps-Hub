import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { NextFunction, Request, Response } from "express";

export type AppsHubAccountType = "online" | "local";

export interface AppsHubSessionUser {
  userKey: string;
  username: string;
  usernameKey: string;
  displayName: string;
  accountType: AppsHubAccountType;
  role: "user" | "admin";
  jti: string;
  iat: number;
  exp: number;
}

export interface AppsHubAuthConfig {
  secret: string;
  appshubSupabaseUrl: string;
  appshubSupabaseKey: string;
  tokenTtlSeconds?: number;
}

declare global {
  // eslint-disable-next-line no-var
  var __appshubRevokedJtis: Map<string, number> | undefined;
}

const DEFAULT_APPSHUB_SUPABASE_URL = "https://csgqsbzgdhlipftufyoi.supabase.co";
const DEFAULT_APPSHUB_SUPABASE_KEY = "sb_publishable_Yj5FWpfG5m8BCi7-yJM2hQ_hdzlhiIM";

export function toSafeAccountKey(username: string): string {
  const cleaned = String(username || "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  if (cleaned.length >= 2) return cleaned;
  return ("acc_" + cleaned).slice(0, 40);
}

export function hashAppsHubPassword(usernameKey: string, password: string): string {
  const raw = `apphub_v1:${usernameKey}:${password}`;
  return crypto.createHash("sha256").update(raw, "utf8").digest("hex");
}

export function resolveOrCreateServerSecret(dataDir: string): string {
  const envSecret = String(
    process.env.APPSHUB_SESSION_SECRET || process.env.APPSHUB_PLANET_SECRET || ""
  ).trim();
  if (envSecret.length >= 16) {
    return envSecret;
  }

  try {
    fs.mkdirSync(dataDir, { recursive: true });
    const keyFile = path.join(dataDir, ".session-secret");
    if (fs.existsSync(keyFile)) {
      const existing = fs.readFileSync(keyFile, "utf8").trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(32).toString("hex");
    fs.writeFileSync(keyFile, generated, { encoding: "utf8", mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString("hex");
  }
}

export function createAppsHubAuthService(partialConfig?: Partial<AppsHubAuthConfig>) {
  const dataDir = path.join(process.cwd(), ".data");
  const secret = partialConfig?.secret || resolveOrCreateServerSecret(dataDir);
  const appshubSupabaseUrl = String(
    partialConfig?.appshubSupabaseUrl ||
      process.env.SUPABASE_URL ||
      process.env.VITE_SUPABASE_URL ||
      DEFAULT_APPSHUB_SUPABASE_URL
  )
    .trim()
    .replace(/\/+$/, "");
  const appshubSupabaseKey = String(
    partialConfig?.appshubSupabaseKey ||
      process.env.SUPABASE_ANON_KEY ||
      process.env.SUPABASE_PUBLISHABLE_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
      DEFAULT_APPSHUB_SUPABASE_KEY
  ).trim();
  const tokenTtlSeconds = partialConfig?.tokenTtlSeconds || 60 * 60 * 24;

  const revokedJtis =
    globalThis.__appshubRevokedJtis ?? (globalThis.__appshubRevokedJtis = new Map<string, number>());

  function pruneRevoked() {
    const now = Date.now();
    for (const [jti, expMs] of revokedJtis.entries()) {
      if (expMs <= now) revokedJtis.delete(jti);
    }
  }

  function signToken(user: Omit<AppsHubSessionUser, "jti" | "iat" | "exp">): {
    token: string;
    session: AppsHubSessionUser;
  } {
    const nowSec = Math.floor(Date.now() / 1000);
    const session: AppsHubSessionUser = {
      ...user,
      jti: crypto.randomBytes(16).toString("base64url"),
      iat: nowSec,
      exp: nowSec + tokenTtlSeconds,
    };
    const payloadB64 = Buffer.from(JSON.stringify(session), "utf8").toString("base64url");
    const sig = crypto
      .createHmac("sha256", secret)
      .update(`v1.${payloadB64}`, "utf8")
      .digest("base64url");
    return { token: `v1.${payloadB64}.${sig}`, session };
  }

  function verifyToken(rawToken: string): AppsHubSessionUser | null {
    const token = String(rawToken || "").trim();
    if (!token) return null;
    const parts = token.split(".");
    if (parts.length !== 3 || parts[0] !== "v1") return null;

    const payloadB64 = parts[1];
    const providedSig = parts[2];
    if (!payloadB64 || !providedSig) return null;

    const expectedSig = crypto
      .createHmac("sha256", secret)
      .update(`v1.${payloadB64}`, "utf8")
      .digest("base64url");

    const bufProvided = Buffer.from(providedSig, "utf8");
    const bufExpected = Buffer.from(expectedSig, "utf8");
    if (bufProvided.length !== bufExpected.length) return null;
    if (!crypto.timingSafeEqual(bufProvided, bufExpected)) return null;

    try {
      const parsed = JSON.parse(
        Buffer.from(payloadB64, "base64url").toString("utf8")
      ) as Partial<AppsHubSessionUser>;
      if (
        !parsed ||
        typeof parsed.userKey !== "string" ||
        typeof parsed.username !== "string" ||
        typeof parsed.usernameKey !== "string" ||
        (parsed.accountType !== "online" && parsed.accountType !== "local") ||
        typeof parsed.jti !== "string" ||
        typeof parsed.exp !== "number"
      ) {
        return null;
      }

      const nowSec = Math.floor(Date.now() / 1000);
      if (parsed.exp <= nowSec) return null;
      pruneRevoked();
      if (revokedJtis.has(parsed.jti)) return null;

      return {
        userKey: parsed.userKey,
        username: parsed.username,
        usernameKey: parsed.usernameKey,
        displayName: String(parsed.displayName || parsed.username),
        accountType: parsed.accountType,
        role: parsed.role === "admin" ? "admin" : "user",
        jti: parsed.jti,
        iat: Number(parsed.iat || nowSec),
        exp: parsed.exp,
      };
    } catch {
      return null;
    }
  }

  function revokeToken(token: string) {
    const parsed = verifyToken(token);
    if (parsed) {
      revokedJtis.set(parsed.jti, parsed.exp * 1000);
    }
  }

  async function verifyOnlineAccountCredentials(
    username: string,
    password: string
  ): Promise<
    | {
        ok: true;
        username: string;
        usernameKey: string;
        displayName: string;
        role: "user" | "admin";
      }
    | { ok: false; status: number; error: string }
  > {
    const cleanUser = String(username || "").trim();
    if (cleanUser.length < 2) {
      return { ok: false, status: 400, error: "Invalid username." };
    }
    if (!password) {
      return { ok: false, status: 401, error: "Password verification is required for online session." };
    }
    const usernameKey = toSafeAccountKey(cleanUser);
    const url = `${appshubSupabaseUrl}/rest/v1/hub_accounts?username_key=eq.${encodeURIComponent(
      usernameKey
    )}&select=username_key,username,display_name,password_hash,role,moderation_status,ban_message,suspended_until_ms&limit=1`;

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    try {
      const resp = await fetch(url, {
        method: "GET",
        headers: {
          apikey: appshubSupabaseKey,
          Authorization: `Bearer ${appshubSupabaseKey}`,
          Accept: "application/json",
        },
        signal: ctrl.signal,
      });

      if (!resp.ok) {
        return {
          ok: false,
          status: resp.status === 404 ? 503 : 502,
          error: "Could not verify AppsHub online account against AppsHub database.",
        };
      }

      const rows = (await resp.json()) as Array<{
        username_key: string;
        username: string;
        display_name?: string;
        password_hash?: string;
        role?: string;
        moderation_status?: string;
        ban_message?: string;
        suspended_until_ms?: number | string | null;
      }>;

      const row = Array.isArray(rows) ? rows[0] : undefined;
      if (!row) {
        return { ok: false, status: 401, error: "Online account not found." };
      }

      const expectedHash = hashAppsHubPassword(usernameKey, password);
      const actualHash = String(row.password_hash || "");
      const a = Buffer.from(actualHash, "utf8");
      const b = Buffer.from(expectedHash, "utf8");
      if (!actualHash || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return { ok: false, status: 401, error: "Invalid AppsHub account credentials." };
      }

      if (row.moderation_status === "banned") {
        return {
          ok: false,
          status: 403,
          error: row.ban_message || "This account has been banned.",
        };
      }
      if (row.moderation_status === "suspended") {
        const until = Number(row.suspended_until_ms || 0);
        if (until > Date.now()) {
          return {
            ok: false,
            status: 403,
            error: row.ban_message || "This account is temporarily suspended.",
          };
        }
      }

      return {
        ok: true,
        username: row.username || cleanUser,
        usernameKey,
        displayName: row.display_name || row.username || cleanUser,
        role: row.role === "admin" ? "admin" : "user",
      };
    } catch {
      return { ok: false, status: 503, error: "AppsHub verification service is unreachable." };
    } finally {
      clearTimeout(timer);
    }
  }

  function extractBearerToken(req: Request): string {
    const authHeader = String(req.headers.authorization || "").trim();
    if (!authHeader.toLowerCase().startsWith("bearer ")) return "";
    return authHeader.slice(7).trim();
  }

  function requireAppsHubSession(
    req: Request & { appshubUser?: AppsHubSessionUser },
    res: Response,
    next: NextFunction
  ) {
    const token = extractBearerToken(req);
    const verified = verifyToken(token);
    if (!verified) {
      res.status(401).json({
        ok: false,
        error: "Valid AppsHub session required. Please log in to AppsHub.",
      });
      return;
    }
    req.appshubUser = verified;
    next();
  }

  function optionalAppsHubSession(req: Request): {
    present: boolean;
    valid: boolean;
    user: AppsHubSessionUser | null;
  } {
    const token = extractBearerToken(req);
    if (!token) return { present: false, valid: false, user: null };
    const user = verifyToken(token);
    return { present: true, valid: Boolean(user), user };
  }

  async function handleIssueSession(req: Request, res: Response) {
    const accountType: AppsHubAccountType =
      req.body?.accountType === "online" ? "online" : "local";
    const username = String(req.body?.username || "").trim();
    const password = String(req.body?.password || "");
    const displayNameInput = String(req.body?.displayName || "").trim();
    const deviceId = String(req.body?.deviceId || "").trim();

    if (username.length < 2) {
      res.status(400).json({ ok: false, error: "Username must be at least 2 characters." });
      return;
    }

    if (accountType === "online") {
      const check = await verifyOnlineAccountCredentials(username, password);
      if (!check.ok) {
        res.status(check.status).json({ ok: false, error: check.error });
        return;
      }
      const { token, session } = signToken({
        userKey: `online:${check.usernameKey}`,
        username: check.username,
        usernameKey: check.usernameKey,
        displayName: check.displayName,
        accountType: "online",
        role: check.role,
      });
      res.setHeader("Cache-Control", "no-store");
      res.json({
        ok: true,
        token,
        expiresAtMs: session.exp * 1000,
        user: {
          userKey: session.userKey,
          username: session.username,
          displayName: session.displayName,
          accountType: session.accountType,
          role: session.role,
        },
      });
      return;
    }

    // Local account: device-scoped identity so separate devices & online accounts remain isolated
    if (deviceId.length < 12) {
      res.status(400).json({
        ok: false,
        error: "Valid device identifier is required for local account session.",
      });
      return;
    }
    const usernameKey = toSafeAccountKey(username);
    const deviceHash = crypto.createHash("sha256").update(deviceId, "utf8").digest("hex").slice(0, 24);
    const { token, session } = signToken({
      userKey: `local:${deviceHash}:${usernameKey}`,
      username,
      usernameKey,
      displayName: displayNameInput || username,
      accountType: "local",
      role: "user",
    });
    res.setHeader("Cache-Control", "no-store");
    res.json({
      ok: true,
      token,
      expiresAtMs: session.exp * 1000,
      user: {
        userKey: session.userKey,
        username: session.username,
        displayName: session.displayName,
        accountType: session.accountType,
        role: session.role,
      },
    });
  }

  function handleLogoutSession(req: Request, res: Response) {
    const token = extractBearerToken(req);
    if (token) revokeToken(token);
    res.json({ ok: true });
  }

  return {
    secret,
    signToken,
    verifyToken,
    revokeToken,
    extractBearerToken,
    requireAppsHubSession,
    optionalAppsHubSession,
    handleIssueSession,
    handleLogoutSession,
  };
}

export type AppsHubAuthService = ReturnType<typeof createAppsHubAuthService>;
