import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const ALLOWED_PLANET_SCOPES = ["profile:read", "games:read"] as const;
export type PlanetScope = (typeof ALLOWED_PLANET_SCOPES)[number];

export interface PlanetGamesProfileDTO {
  planetUserId: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  bio: string;
  role: string;
  createdAt: string | null;
}

export interface PlanetGamesConnectionRecord {
  appshubUserKey: string;
  appshubUsername: string;
  appshubAccountType: "online" | "local";
  planetUserId: string;
  scopes: PlanetScope[];
  accessToken: string;
  refreshToken?: string;
  tokenType: string;
  expiresAtMs: number;
  revoked: boolean;
  linkedAtMs: number;
  updatedAtMs: number;
  lastVerifiedAtMs?: number;
  cachedProfile?: PlanetGamesProfileDTO | null;
}

export class LinkConflictError extends Error {
  status = 409;
  constructor(message: string) {
    super(message);
    this.name = "LinkConflictError";
  }
}

export function normalizeAllowedScopes(input: unknown): PlanetScope[] {
  const rawList: string[] = Array.isArray(input)
    ? input.map((v) => String(v))
    : typeof input === "string"
    ? input.split(/[\s,]+/).filter(Boolean)
    : [];

  const out: PlanetScope[] = [];
  for (const s of rawList) {
    if ((ALLOWED_PLANET_SCOPES as readonly string[]).includes(s) && !out.includes(s as PlanetScope)) {
      out.push(s as PlanetScope);
    }
  }
  return out;
}

interface EncryptedEnvelope {
  v: 1;
  iv: string;
  tag: string;
  data: string;
}

function deriveAesKey(secret: string): Buffer {
  return crypto.createHash("sha256").update(`planet-store-v1:${secret}`, "utf8").digest();
}

function encryptJson(key: Buffer, payload: unknown): EncryptedEnvelope {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    v: 1,
    iv: iv.toString("base64url"),
    tag: tag.toString("base64url"),
    data: encrypted.toString("base64url"),
  };
}

function decryptJson<T>(key: Buffer, env: EncryptedEnvelope): T | null {
  try {
    if (!env || env.v !== 1 || !env.iv || !env.tag || !env.data) return null;
    const iv = Buffer.from(env.iv, "base64url");
    const tag = Buffer.from(env.tag, "base64url");
    const ciphertext = Buffer.from(env.data, "base64url");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
    return JSON.parse(decrypted) as T;
  } catch {
    return null;
  }
}

export function createPlanetGamesStore(options: {
  encryptionSecret: string;
  filePath?: string;
}) {
  const aesKey = deriveAesKey(options.encryptionSecret);
  const storePath =
    options.filePath || path.join(process.cwd(), ".data", "planet-connections.enc.json");

  let byAppsHubKey = new Map<string, PlanetGamesConnectionRecord>();

  function loadFromDisk() {
    try {
      if (!fs.existsSync(storePath)) return;
      const raw = fs.readFileSync(storePath, "utf8");
      if (!raw.trim()) return;
      const env = JSON.parse(raw) as EncryptedEnvelope;
      const parsed = decryptJson<Record<string, PlanetGamesConnectionRecord>>(aesKey, env);
      if (parsed && typeof parsed === "object") {
        byAppsHubKey = new Map(Object.entries(parsed));
      }
    } catch {
      byAppsHubKey = new Map();
    }
  }

  function flushToDisk() {
    try {
      fs.mkdirSync(path.dirname(storePath), { recursive: true });
      const obj = Object.fromEntries(byAppsHubKey.entries());
      const env = encryptJson(aesKey, obj);
      const tmpPath = `${storePath}.tmp.${process.pid}`;
      fs.writeFileSync(tmpPath, JSON.stringify(env), { encoding: "utf8", mode: 0o600 });
      fs.renameSync(tmpPath, storePath);
    } catch {
      // Keep running in memory if disk write fails in read-only sandbox
    }
  }

  loadFromDisk();

  function getByAppsHubKey(appshubUserKey: string): PlanetGamesConnectionRecord | null {
    const rec = byAppsHubKey.get(appshubUserKey);
    return rec ? { ...rec, scopes: [...rec.scopes] } : null;
  }

  function getByPlanetUserId(planetUserId: string): PlanetGamesConnectionRecord | null {
    for (const rec of byAppsHubKey.values()) {
      if (rec.planetUserId === planetUserId) {
        return { ...rec, scopes: [...rec.scopes] };
      }
    }
    return null;
  }

  function saveConnection(record: PlanetGamesConnectionRecord): PlanetGamesConnectionRecord {
    const cleanScopes = normalizeAllowedScopes(record.scopes);
    if (cleanScopes.length === 0) {
      throw new Error("At least one valid Planet Games scope (profile:read or games:read) is required.");
    }

    // Strict 1:1 link uniqueness:
    // 1) Disallow linking the same Planet Games user to a different AppsHub user
    for (const existing of byAppsHubKey.values()) {
      if (
        existing.planetUserId === record.planetUserId &&
        existing.appshubUserKey !== record.appshubUserKey &&
        !existing.revoked
      ) {
        throw new LinkConflictError(
          "This Planet Games account is already connected to another AppsHub account. Disconnect it there first."
        );
      }
    }

    // 2) Disallow overwriting an existing active link to a different Planet Games account without disconnecting first
    const current = byAppsHubKey.get(record.appshubUserKey);
    if (current && !current.revoked && current.planetUserId !== record.planetUserId) {
      throw new LinkConflictError(
        "This AppsHub account is already connected to a different Planet Games account. Disconnect first before linking another."
      );
    }

    const stored: PlanetGamesConnectionRecord = {
      ...record,
      scopes: cleanScopes,
      linkedAtMs: current?.linkedAtMs || record.linkedAtMs || Date.now(),
      updatedAtMs: Date.now(),
    };
    byAppsHubKey.set(record.appshubUserKey, stored);
    flushToDisk();
    return { ...stored, scopes: [...stored.scopes] };
  }

  function updateTokens(
    appshubUserKey: string,
    patch: Partial<
      Pick<
        PlanetGamesConnectionRecord,
        "accessToken" | "refreshToken" | "expiresAtMs" | "revoked" | "lastVerifiedAtMs" | "cachedProfile" | "scopes"
      >
    >
  ): PlanetGamesConnectionRecord | null {
    const existing = byAppsHubKey.get(appshubUserKey);
    if (!existing) return null;
    const updated: PlanetGamesConnectionRecord = {
      ...existing,
      ...patch,
      scopes: patch.scopes ? normalizeAllowedScopes(patch.scopes) : existing.scopes,
      updatedAtMs: Date.now(),
    };
    byAppsHubKey.set(appshubUserKey, updated);
    flushToDisk();
    return { ...updated, scopes: [...updated.scopes] };
  }

  function markRevoked(appshubUserKey: string): boolean {
    const existing = byAppsHubKey.get(appshubUserKey);
    if (!existing) return false;
    existing.revoked = true;
    existing.accessToken = "";
    existing.refreshToken = undefined;
    existing.updatedAtMs = Date.now();
    byAppsHubKey.set(appshubUserKey, existing);
    flushToDisk();
    return true;
  }

  function disconnect(appshubUserKey: string): PlanetGamesConnectionRecord | null {
    const existing = byAppsHubKey.get(appshubUserKey) || null;
    if (existing) {
      byAppsHubKey.delete(appshubUserKey);
      flushToDisk();
    }
    return existing;
  }

  return {
    getByAppsHubKey,
    getByPlanetUserId,
    saveConnection,
    updateTokens,
    markRevoked,
    disconnect,
  };
}

export type PlanetGamesStore = ReturnType<typeof createPlanetGamesStore>;
