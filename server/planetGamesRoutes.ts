import crypto from "node:crypto";
import express from "express";
import type { Request, Response } from "express";
import type { AppsHubAuthService, AppsHubSessionUser } from "./appshubAuth.ts";
import {
  PLANET_ECOSYSTEM,
  PlanetGamesApiError,
  type PlanetGamesClient,
  type PlanetGamesGameDTO,
} from "./planetGamesClient.ts";
import {
  ALLOWED_PLANET_SCOPES,
  LinkConflictError,
  type PlanetGamesProfileDTO,
  type PlanetGamesStore,
  type PlanetScope,
  normalizeAllowedScopes,
} from "./planetGamesStore.ts";

interface PendingOAuthTransaction {
  nonceHash: string;
  codeVerifier: string;
  appshubUserKey: string;
  appshubUsername: string;
  appshubAccountType: "online" | "local";
  requestedScopes: PlanetScope[];
  redirectUri: string;
  origin: string;
  expiresAtMs: number;
}

declare global {
  // eslint-disable-next-line no-var
  var __pgOAuthTransactions: Map<string, PendingOAuthTransaction> | undefined;
}

const OAUTH_NONCE_COOKIE = "pg_oauth_state_nonce";
const OAUTH_TX_TTL_MS = 10 * 60 * 1000;

type AuthedRequest = Request & { appshubUser?: AppsHubSessionUser };

function parseCookies(rawHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!rawHeader) return out;
  for (const part of rawHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) {
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
  }
  return out;
}

function sha256Base64Url(input: string): string {
  return crypto.createHash("sha256").update(input, "utf8").digest("base64url");
}

function resolveCanonicalAppOrigin(req: Request, appUrlOverride?: string): string {
  const configured = String(appUrlOverride || process.env.APP_URL || "").trim().replace(/\/+$/, "");
  if (configured) {
    try {
      const parsed = new URL(configured);
      return `${parsed.protocol}//${parsed.host}`;
    } catch {
      // ignore invalid APP_URL
    }
  }
  // Local test / direct localhost fallback only (never trust arbitrary Host header when APP_URL is configured)
  const originHeader = String(req.headers.origin || "").trim();
  if (originHeader) {
    try {
      const parsed = new URL(originHeader);
      if (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") {
        return `${parsed.protocol}//${parsed.host}`;
      }
    } catch {
      // ignore
    }
  }
  const host = String(req.headers.host || "").trim();
  if (/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host)) {
    return `http://${host}`;
  }
  return "";
}

function escapeJsonForHtml(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
}

function renderOAuthCallbackHtml(params: {
  ok: boolean;
  targetOrigin: string;
  message: string;
  payload: Record<string, unknown>;
}) {
  const safeOriginJson = escapeJsonForHtml(params.targetOrigin || "*");
  const safeMsgJson = escapeJsonForHtml(params.payload);
  const title = params.ok ? "Planet Games Connected" : "Planet Games Connection Error";
  const escapedMsg = String(params.message || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${title}</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #0f172a;
      color: #f8fafc;
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
    }
    .card {
      max-width: 420px;
      width: 100%;
      background: #1e293b;
      border: 1px solid #334155;
      border-radius: 16px;
      padding: 24px;
      text-align: center;
      box-shadow: 0 16px 40px rgba(0,0,0,0.35);
    }
    h1 { font-size: 18px; margin: 0 0 10px; }
    p { font-size: 14px; color: #cbd5e1; line-height: 1.5; margin: 0 0 18px; }
    button {
      background: #4f46e5;
      color: #fff;
      border: 0;
      border-radius: 10px;
      padding: 10px 18px;
      font-weight: 600;
      font-size: 14px;
      cursor: pointer;
    }
  </style>
</head>
<body>
  <div class="card">
    <h1>${params.ok ? "🪐 " : "⚠️ "}${title}</h1>
    <p>${escapedMsg}</p>
    <button type="button" onclick="window.close()">Close Window</button>
  </div>
  <script>
    (function () {
      var targetOrigin = ${safeOriginJson};
      var payload = ${safeMsgJson};
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(payload, targetOrigin || window.location.origin);
        }
      } catch (e) {}
      setTimeout(function () {
        try { window.close(); } catch (e) {}
      }, 350);
    })();
  </script>
</body>
</html>`;
}

export interface ServerAiPlanetContextResult {
  connected: boolean;
  revoked?: boolean;
  tokenExpired?: boolean;
  unavailable?: boolean;
  error?: string;
  planetUserId?: string;
  scopes: PlanetScope[];
  profile: PlanetGamesProfileDTO | null;
  games: PlanetGamesGameDTO[];
  ecosystem: typeof PLANET_ECOSYSTEM;
  contextText: string;
}

export function createPlanetGamesRouter(deps: {
  auth: AppsHubAuthService;
  store: PlanetGamesStore;
  client: PlanetGamesClient;
  appUrlOverride?: string;
}) {
  const { auth, store, client } = deps;
  const router = express.Router();

  const pendingTxs =
    globalThis.__pgOAuthTransactions ??
    (globalThis.__pgOAuthTransactions = new Map<string, PendingOAuthTransaction>());

  function prunePendingTxs() {
    const now = Date.now();
    for (const [k, v] of pendingTxs.entries()) {
      if (v.expiresAtMs <= now) pendingTxs.delete(k);
    }
  }

  async function buildAiPlanetContextForUser(
    user: AppsHubSessionUser,
    options?: { includeProfile?: boolean; includeGames?: boolean }
  ): Promise<ServerAiPlanetContextResult> {
    const conn = store.getByAppsHubKey(user.userKey);
    if (!conn) {
      return {
        connected: false,
        scopes: [],
        profile: null,
        games: [],
        ecosystem: PLANET_ECOSYSTEM,
        contextText:
          "[PLANET GAMES STATUS]\nUser has NOT connected a Planet Games account in AppsHub Account Settings.",
      };
    }

    if (conn.revoked || !conn.accessToken) {
      return {
        connected: false,
        revoked: true,
        scopes: [],
        profile: null,
        games: [],
        ecosystem: PLANET_ECOSYSTEM,
        contextText:
          "[PLANET GAMES STATUS]\nPlanet Games connection was revoked or expired. User must reconnect in Account Settings.",
      };
    }

    const wantProfile = options?.includeProfile !== false && conn.scopes.includes("profile:read");
    const wantGames = options?.includeGames !== false && conn.scopes.includes("games:read");

    let profile: PlanetGamesProfileDTO | null = null;
    let games: PlanetGamesGameDTO[] = [];
    let unavailable = false;
    let authFailureCode: string | null = null;
    let authFailureMsg: string | null = null;

    if (wantProfile) {
      try {
        profile = await client.getProfile(conn);
      } catch (err) {
        if (err instanceof PlanetGamesApiError) {
          if (err.status === 401) {
            authFailureCode = err.code;
            authFailureMsg = err.message;
          } else if (err.code === "PLANET_GAMES_UNAVAILABLE") {
            unavailable = true;
          }
        }
      }
    }

    if (!authFailureCode && !unavailable && wantGames) {
      try {
        const res = await client.getGames(conn);
        games = res.games;
      } catch (err) {
        if (err instanceof PlanetGamesApiError) {
          if (err.status === 401) {
            authFailureCode = err.code;
            authFailureMsg = err.message;
          } else if (err.code === "PLANET_GAMES_UNAVAILABLE") {
            unavailable = true;
          }
        }
      }
    }

    if (authFailureCode) {
      return {
        connected: false,
        revoked: authFailureCode === "PLANET_GAMES_REVOKED" || authFailureCode === "PLANET_GAMES_TOKEN_REVOKED",
        tokenExpired: authFailureCode === "PLANET_GAMES_TOKEN_EXPIRED",
        error: authFailureMsg || "Planet Games authorization needs reconnection.",
        scopes: [],
        profile: null,
        games: [],
        ecosystem: PLANET_ECOSYSTEM,
        contextText: `[PLANET GAMES STATUS]\n${authFailureMsg || "Planet Games token expired/revoked; reconnect in Account Settings."}`,
      };
    }

    const lines: string[] = [
      "[AUTHORIZED PLANET GAMES CONTEXT]",
      `AppsHub Account: ${user.username} (${user.accountType})`,
      `Connected Planet Games ID: ${conn.planetUserId}`,
      `Authorized Scopes: ${conn.scopes.join(", ")}`,
    ];

    if (unavailable) {
      lines.push("Live Status: Planet Games service temporarily unreachable.");
    }
    if (conn.scopes.includes("profile:read")) {
      if (profile) {
        lines.push(
          `Planet Profile: ${profile.displayName}${profile.username ? ` (@${profile.username})` : ""} · Role: ${profile.role}`
        );
      } else {
        lines.push("Planet Profile: Authorized (no profile fields available right now).");
      }
    } else {
      lines.push("Planet Profile: Not authorized (missing profile:read scope).");
    }

    if (conn.scopes.includes("games:read")) {
      if (games.length > 0) {
        lines.push(
          `Connected Games (${games.length}): ` +
            games
              .map(
                (g) =>
                  `${g.gameName} [${g.planet}]` +
                  (g.accountHandle ? ` handle=${g.accountHandle}` : "") +
                  (g.level !== null ? ` level=${g.level}` : "") +
                  (g.status ? ` status=${g.status}` : "")
              )
              .join("; ")
        );
      } else {
        lines.push("Connected Games: None linked on Planet Games yet.");
      }
    } else {
      lines.push("Connected Games: Not authorized (missing games:read scope).");
    }

    lines.push(
      "Planet Games Ecosystem: Sun=AppsHub, Jupiter=Jupiter 2011, Neptune=Signal Zero, Earth=Planet Earth, Mercury/Venus/Mars/Saturn/Uranus=Coming Soon."
    );

    return {
      connected: true,
      unavailable,
      planetUserId: conn.planetUserId,
      scopes: conn.scopes,
      profile,
      games,
      ecosystem: PLANET_ECOSYSTEM,
      contextText: lines.join("\n"),
    };
  }

  // 1. Connection & ecosystem capabilities status
  router.get(
    "/api/planet-games/status",
    auth.requireAppsHubSession,
    async (req: AuthedRequest, res: Response) => {
      const user = req.appshubUser!;
      const capabilities = client.getCapabilities();
      const conn = store.getByAppsHubKey(user.userKey);
      res.setHeader("Cache-Control", "no-store");

      if (!conn) {
        res.json({
          ok: true,
          connected: false,
          capabilities,
          ecosystem: PLANET_ECOSYSTEM,
          allowedScopes: ALLOWED_PLANET_SCOPES,
          connection: null,
        });
        return;
      }

      const tokenExpired = conn.expiresAtMs > 0 && Date.now() >= conn.expiresAtMs - 15_000;
      res.json({
        ok: true,
        connected: !conn.revoked,
        capabilities,
        ecosystem: PLANET_ECOSYSTEM,
        allowedScopes: ALLOWED_PLANET_SCOPES,
        connection: {
          planetUserId: conn.planetUserId,
          scopes: conn.scopes,
          revoked: conn.revoked,
          tokenExpired: tokenExpired && !conn.refreshToken,
          linkedAtMs: conn.linkedAtMs,
          updatedAtMs: conn.updatedAtMs,
          lastVerifiedAtMs: conn.lastVerifiedAtMs || null,
          profile: conn.cachedProfile || null,
        },
      });
    }
  );

  // 2. OAuth 2.0 Authorization Code + PKCE Start
  router.post(
    "/api/planet-games/oauth/start",
    auth.requireAppsHubSession,
    (req: AuthedRequest, res: Response) => {
      const user = req.appshubUser!;
      const cfg = client.config;

      if (!cfg.oauthAuthorizeUrl || !cfg.oauthTokenUrl || !cfg.oauthClientId) {
        res.status(503).json({
          ok: false,
          notConfigured: true,
          error:
            "Planet Games OAuth 2.0 provider endpoints are not configured on this server yet.",
        });
        return;
      }

      const requestedRaw = req.body?.scopes ?? [...ALLOWED_PLANET_SCOPES];
      const requestedList: string[] = Array.isArray(requestedRaw)
        ? requestedRaw.map((v: unknown) => String(v).trim()).filter(Boolean)
        : String(requestedRaw || "").split(/[\s,]+/).filter(Boolean);

      const hasDisallowedScope = requestedList.some(
        (s) => !(ALLOWED_PLANET_SCOPES as readonly string[]).includes(s)
      );
      if (hasDisallowedScope) {
        res.status(400).json({
          ok: false,
          error: "Only profile:read and games:read scopes may be requested.",
        });
        return;
      }

      const requestedScopes = normalizeAllowedScopes(requestedList);
      if (requestedScopes.length === 0) {
        res.status(400).json({
          ok: false,
          error: "At least one scope (profile:read or games:read) is required.",
        });
        return;
      }

      const origin = resolveCanonicalAppOrigin(req, deps.appUrlOverride);
      if (!origin) {
        res.status(500).json({
          ok: false,
          error: "APP_URL is not configured for OAuth callback generation.",
        });
        return;
      }
      const redirectUri = `${origin}/api/planet-games/oauth/callback`;

      prunePendingTxs();
      const state = crypto.randomBytes(24).toString("base64url");
      const nonce = crypto.randomBytes(24).toString("base64url");
      const codeVerifier = crypto.randomBytes(32).toString("base64url");
      const codeChallenge = sha256Base64Url(codeVerifier);

      pendingTxs.set(state, {
        nonceHash: sha256Base64Url(nonce),
        codeVerifier,
        appshubUserKey: user.userKey,
        appshubUsername: user.username,
        appshubAccountType: user.accountType,
        requestedScopes,
        redirectUri,
        origin,
        expiresAtMs: Date.now() + OAUTH_TX_TTL_MS,
      });

      const isHttps = origin.startsWith("https://") || req.secure;
      res.cookie(OAUTH_NONCE_COOKIE, nonce, {
        httpOnly: true,
        sameSite: isHttps ? "none" : "lax",
        secure: isHttps,
        path: "/api/planet-games/oauth/callback",
        maxAge: OAUTH_TX_TTL_MS,
      });

      let authUrlObj: URL;
      try {
        authUrlObj = new URL(cfg.oauthAuthorizeUrl);
      } catch {
        pendingTxs.delete(state);
        res.status(500).json({
          ok: false,
          error: "Invalid PLANET_GAMES_OAUTH_AUTHORIZE_URL configuration.",
        });
        return;
      }

      authUrlObj.searchParams.set("response_type", "code");
      authUrlObj.searchParams.set("client_id", cfg.oauthClientId);
      authUrlObj.searchParams.set("redirect_uri", redirectUri);
      authUrlObj.searchParams.set("scope", requestedScopes.join(" "));
      authUrlObj.searchParams.set("state", state);
      authUrlObj.searchParams.set("code_challenge", codeChallenge);
      authUrlObj.searchParams.set("code_challenge_method", "S256");

      res.setHeader("Cache-Control", "no-store");
      res.json({
        ok: true,
        authorizeUrl: authUrlObj.toString(),
        redirectUri,
        scopes: requestedScopes,
      });
    }
  );

  // 3. OAuth 2.0 Callback (register with & without trailing slash; never return 502/503/504 HTML)
  async function handleOAuthCallback(req: Request, res: Response) {
    const fallbackOrigin = resolveCanonicalAppOrigin(req, deps.appUrlOverride);
    const sendPopupResult = (
      statusCode: number,
      ok: boolean,
      targetOrigin: string,
      message: string,
      extra?: Record<string, unknown>
    ) => {
      res.clearCookie(OAUTH_NONCE_COOKIE, { path: "/api/planet-games/oauth/callback" });
      res.setHeader("Cache-Control", "no-store");
      res.status(statusCode).type("html").send(
        renderOAuthCallbackHtml({
          ok,
          targetOrigin: targetOrigin || fallbackOrigin || "*",
          message,
          payload: {
            type: ok ? "PLANET_GAMES_OAUTH_SUCCESS" : "PLANET_GAMES_OAUTH_ERROR",
            ok,
            error: ok ? undefined : message,
            ...(extra || {}),
          },
        })
      );
    };

    const providerError = String(req.query.error || "").trim();
    const providerErrorDesc = String(req.query.error_description || "").trim();
    const state = String(req.query.state || "").trim();
    const code = String(req.query.code || "").trim();

    prunePendingTxs();
    const tx = state ? pendingTxs.get(state) : undefined;
    if (state && tx) {
      // Single-use transaction: delete immediately to prevent replay attacks
      pendingTxs.delete(state);
    }

    if (providerError) {
      const msg = providerErrorDesc || `Planet Games authorization failed (${providerError}).`;
      sendPopupResult(400, false, tx?.origin || fallbackOrigin, msg);
      return;
    }

    if (!state || !code || !tx || tx.expiresAtMs <= Date.now()) {
      sendPopupResult(
        400,
        false,
        tx?.origin || fallbackOrigin,
        "OAuth authorization state is invalid, expired, or already used. Please try connecting again."
      );
      return;
    }

    // Verify browser-bound CSRF nonce cookie
    const cookies = parseCookies(req.headers.cookie);
    const cookieNonce = String(cookies[OAUTH_NONCE_COOKIE] || "").trim();
    if (!cookieNonce || sha256Base64Url(cookieNonce) !== tx.nonceHash) {
      sendPopupResult(
        400,
        false,
        tx.origin,
        "Browser security validation failed (CSRF state mismatch). Please try again from AppsHub."
      );
      return;
    }

    const cfg = client.config;
    if (!cfg.oauthTokenUrl || !cfg.oauthClientId) {
      sendPopupResult(
        400,
        false,
        tx.origin,
        "Planet Games OAuth token endpoint is not configured on AppsHub."
      );
      return;
    }

    try {
      // Exchange authorization code + PKCE verifier
      const form = new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: tx.redirectUri,
        client_id: cfg.oauthClientId,
        code_verifier: tx.codeVerifier,
      });
      if (cfg.oauthClientSecret) {
        form.set("client_secret", cfg.oauthClientSecret);
      }

      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), cfg.requestTimeoutMs);
      let tokenResp: globalThis.Response;
      try {
        tokenResp = await fetch(cfg.oauthTokenUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Accept: "application/json",
          },
          body: form.toString(),
          signal: ctrl.signal,
        });
      } finally {
        clearTimeout(timer);
      }

      if (!tokenResp.ok) {
        const errBody = (await tokenResp.json().catch(() => ({}))) as {
          error_description?: string;
          error?: string;
        };
        sendPopupResult(
          400,
          false,
          tx.origin,
          errBody.error_description ||
            errBody.error ||
            `Could not complete Planet Games authorization (${tokenResp.status}).`
        );
        return;
      }

      const tokenBody = (await tokenResp.json().catch(() => ({}))) as {
        access_token?: string;
        refresh_token?: string;
        token_type?: string;
        expires_in?: number;
        scope?: string;
      };

      const accessToken = String(tokenBody.access_token || "").trim();
      if (!accessToken) {
        sendPopupResult(400, false, tx.origin, "Planet Games did not return an access token.");
        return;
      }

      const grantedScopes = tokenBody.scope
        ? normalizeAllowedScopes(tokenBody.scope).filter((s) => tx.requestedScopes.includes(s))
        : [...tx.requestedScopes];

      if (grantedScopes.length === 0) {
        sendPopupResult(
          400,
          false,
          tx.origin,
          "Planet Games did not grant authorized read scopes (profile:read / games:read)."
        );
        return;
      }

      // Cryptographically verify user identity using the returned access token (never trust query/body IDs or email matches)
      const verifiedProfile = await client.fetchUserInfoWithAccessToken(accessToken);
      const expiresInSec = Number(tokenBody.expires_in) || 3600;

      const saved = store.saveConnection({
        appshubUserKey: tx.appshubUserKey,
        appshubUsername: tx.appshubUsername,
        appshubAccountType: tx.appshubAccountType,
        planetUserId: verifiedProfile.planetUserId,
        scopes: grantedScopes,
        accessToken,
        refreshToken: tokenBody.refresh_token ? String(tokenBody.refresh_token) : undefined,
        tokenType: String(tokenBody.token_type || "Bearer"),
        expiresAtMs: Date.now() + expiresInSec * 1000,
        revoked: false,
        linkedAtMs: Date.now(),
        updatedAtMs: Date.now(),
        lastVerifiedAtMs: Date.now(),
        cachedProfile: verifiedProfile,
      });

      await client.recordLinkInPlanetDatabaseBestEffort(saved);

      sendPopupResult(
        200,
        true,
        tx.origin,
        "Your Planet Games account is now connected to AppsHub. You can return to AppsHub.",
        {
          planetUserId: saved.planetUserId,
          scopes: saved.scopes,
        }
      );
    } catch (err) {
      if (err instanceof LinkConflictError) {
        sendPopupResult(409, false, tx.origin, err.message);
        return;
      }
      if (err instanceof PlanetGamesApiError) {
        sendPopupResult(400, false, tx.origin, err.message);
        return;
      }
      sendPopupResult(
        400,
        false,
        tx.origin,
        "Planet Games connection could not be completed. Please try again."
      );
    }
  }

  router.get("/api/planet-games/oauth/callback", handleOAuthCallback);
  router.get("/api/planet-games/oauth/callback/", handleOAuthCallback);

  // 4. Connected Planet Games Profile
  router.get(
    "/api/planet-games/profile",
    auth.requireAppsHubSession,
    async (req: AuthedRequest, res: Response) => {
      const user = req.appshubUser!;
      const conn = store.getByAppsHubKey(user.userKey);
      if (!conn) {
        res.status(404).json({
          ok: false,
          connected: false,
          error: "No Planet Games account is connected to this AppsHub account.",
        });
        return;
      }

      try {
        const profile = await client.getProfile(conn);
        res.setHeader("Cache-Control", "no-store");
        res.json({
          ok: true,
          connected: true,
          scopes: conn.scopes,
          profile,
        });
      } catch (err) {
        if (err instanceof PlanetGamesApiError) {
          res.status(err.status).json({
            ok: false,
            code: err.code,
            requiresReconnect: err.requiresReconnect,
            error: err.message,
          });
          return;
        }
        res.status(503).json({
          ok: false,
          error: "Planet Games profile service is unavailable.",
        });
      }
    }
  );

  // 5. Connected Planet Games Game Accounts & Ecosystem
  router.get(
    "/api/planet-games/games",
    auth.requireAppsHubSession,
    async (req: AuthedRequest, res: Response) => {
      const user = req.appshubUser!;
      const conn = store.getByAppsHubKey(user.userKey);
      if (!conn) {
        res.status(404).json({
          ok: false,
          connected: false,
          error: "No Planet Games account is connected to this AppsHub account.",
        });
        return;
      }

      try {
        const data = await client.getGames(conn);
        res.setHeader("Cache-Control", "no-store");
        res.json({
          ok: true,
          connected: true,
          scopes: conn.scopes,
          games: data.games,
          ecosystem: data.ecosystem,
        });
      } catch (err) {
        if (err instanceof PlanetGamesApiError) {
          res.status(err.status).json({
            ok: false,
            code: err.code,
            requiresReconnect: err.requiresReconnect,
            error: err.message,
          });
          return;
        }
        res.status(503).json({
          ok: false,
          error: "Planet Games games service is unavailable.",
        });
      }
    }
  );

  // 6. Disconnect Planet Games (only disconnects authenticated caller's link)
  router.post(
    "/api/planet-games/disconnect",
    auth.requireAppsHubSession,
    async (req: AuthedRequest, res: Response) => {
      const user = req.appshubUser!;
      const removed = store.disconnect(user.userKey);
      let upstreamRevoked = false;
      if (removed) {
        upstreamRevoked = await client.revokeUpstreamToken(removed);
      }
      res.setHeader("Cache-Control", "no-store");
      res.json({
        ok: true,
        disconnected: true,
        wasConnected: Boolean(removed),
        upstreamRevoked,
      });
    }
  );

  // 7. Server-verified AI Context Endpoint
  router.get(
    "/api/ai/planet-games/context",
    auth.requireAppsHubSession,
    async (req: AuthedRequest, res: Response) => {
      const user = req.appshubUser!;
      const ctx = await buildAiPlanetContextForUser(user);
      res.setHeader("Cache-Control", "no-store");
      res.json({
        ok: true,
        appshubUser: {
          username: user.username,
          accountType: user.accountType,
        },
        ...ctx,
      });
    }
  );

  // 8. Server-verified AI Planet Games Query Endpoint (never trusts user/account IDs from request/prompt)
  router.post(
    "/api/ai/planet-games/query",
    auth.requireAppsHubSession,
    async (req: AuthedRequest, res: Response) => {
      const user = req.appshubUser!;
      const query = String(req.body?.query || "").trim();
      const scopeHint = String(req.body?.scopeHint || "all").toLowerCase();

      const includeProfile = scopeHint !== "games";
      const includeGames = scopeHint !== "profile";
      const ctx = await buildAiPlanetContextForUser(user, { includeProfile, includeGames });

      if (!ctx.connected) {
        res.json({
          ok: true,
          connected: false,
          revoked: ctx.revoked,
          tokenExpired: ctx.tokenExpired,
          error: ctx.error,
          dataAccess: { profileRead: false, gamesRead: false },
          summary: ctx.error || "No Planet Games account is connected for this AppsHub session.",
          contextText: ctx.contextText,
          ecosystem: ctx.ecosystem,
        });
        return;
      }

      const wantsGames = /game|jupiter|neptune|signal|earth|planet|play|level|achievement/i.test(
        query
      );
      const wantsProfile = /profile|who|account|name|id|planet games|status/i.test(query);

      const summaryParts: string[] = [];
      if (includeProfile && (!wantsGames || wantsProfile)) {
        if (ctx.scopes.includes("profile:read") && ctx.profile) {
          summaryParts.push(
            `Planet Games profile: ${ctx.profile.displayName}` +
              (ctx.profile.username ? ` (@${ctx.profile.username})` : "") +
              ` [ID: ${ctx.profile.planetUserId}]`
          );
        } else if (!ctx.scopes.includes("profile:read")) {
          summaryParts.push("Profile data not authorized (missing profile:read scope).");
        }
      }

      if (includeGames && (wantsGames || !wantsProfile)) {
        if (ctx.scopes.includes("games:read")) {
          if (ctx.games.length > 0) {
            summaryParts.push(
              `Connected games (${ctx.games.length}): ` +
                ctx.games.map((g) => `${g.gameName} (${g.planet})`).join(", ")
            );
          } else {
            summaryParts.push("No connected Planet Games game accounts found yet.");
          }
        } else {
          summaryParts.push("Games data not authorized (missing games:read scope).");
        }
      }

      res.setHeader("Cache-Control", "no-store");
      res.json({
        ok: true,
        connected: true,
        dataAccess: {
          profileRead: ctx.scopes.includes("profile:read"),
          gamesRead: ctx.scopes.includes("games:read"),
        },
        summary: summaryParts.join(" | ") || ctx.contextText,
        contextText: ctx.contextText,
        profile: ctx.scopes.includes("profile:read") ? ctx.profile : null,
        games: ctx.scopes.includes("games:read") ? ctx.games : [],
        ecosystem: ctx.ecosystem,
      });
    }
  );

  return { router, buildAiPlanetContextForUser };
}
