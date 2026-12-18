import {
  type PlanetGamesConnectionRecord,
  type PlanetGamesProfileDTO,
  type PlanetGamesStore,
  type PlanetScope,
  normalizeAllowedScopes,
} from "./planetGamesStore.ts";

export interface PlanetEcosystemEntry {
  planet: string;
  project: string;
  status: "hub" | "active" | "coming_soon";
  role: string;
}

export const PLANET_ECOSYSTEM: PlanetEcosystemEntry[] = [
  { planet: "Sun", project: "AppsHub", status: "hub", role: "Central Application Hub" },
  { planet: "Jupiter", project: "Jupiter 2011", status: "active", role: "Game World" },
  { planet: "Neptune", project: "Signal Zero", status: "active", role: "Game World" },
  { planet: "Earth", project: "Planet Earth", status: "active", role: "Game World" },
  { planet: "Mercury", project: "Coming Soon", status: "coming_soon", role: "Planned Expansion" },
  { planet: "Venus", project: "Coming Soon", status: "coming_soon", role: "Planned Expansion" },
  { planet: "Mars", project: "Coming Soon", status: "coming_soon", role: "Planned Expansion" },
  { planet: "Saturn", project: "Coming Soon", status: "coming_soon", role: "Planned Expansion" },
  { planet: "Uranus", project: "Coming Soon", status: "coming_soon", role: "Planned Expansion" },
];

export interface PlanetGamesGameDTO {
  id: string;
  gameKey: string;
  gameName: string;
  planet: string;
  status: string;
  accountHandle: string;
  level: number | null;
  achievementsCount: number | null;
  playtimeMinutes: number | null;
  lastPlayedAt: string | null;
}

export interface PlanetGamesConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
  supabaseServiceRoleKey: string;
  oauthClientId: string;
  oauthClientSecret: string;
  oauthAuthorizeUrl: string;
  oauthTokenUrl: string;
  oauthUserinfoUrl: string;
  oauthRevokeUrl: string;
  profilesTableOverride: string;
  gamesTableOverride: string;
  linksTableOverride: string;
  requestTimeoutMs: number;
}

export class PlanetGamesApiError extends Error {
  status: number;
  code: string;
  requiresReconnect: boolean;

  constructor(
    message: string,
    status: number,
    code: string,
    requiresReconnect = false
  ) {
    super(message);
    this.name = "PlanetGamesApiError";
    this.status = status;
    this.code = code;
    this.requiresReconnect = requiresReconnect;
  }
}

interface DiscoveredTableMeta {
  name: string;
  columns: Set<string>;
}

interface DiscoveredSchema {
  fetchedAtMs: number;
  profilesTable: DiscoveredTableMeta | null;
  gamesTable: DiscoveredTableMeta | null;
  linksTable: DiscoveredTableMeta | null;
}

const KNOWN_GAME_PLANETS: Array<{ match: RegExp; planet: string; display: string }> = [
  { match: /jupiter/i, planet: "Jupiter", display: "Jupiter 2011" },
  { match: /signal[\s_-]*zero|neptune/i, planet: "Neptune", display: "Signal Zero" },
  { match: /planet[\s_-]*earth|earth/i, planet: "Earth", display: "Planet Earth" },
  { match: /appshub|sun/i, planet: "Sun", display: "AppsHub" },
  { match: /mercury/i, planet: "Mercury", display: "Coming Soon" },
  { match: /venus/i, planet: "Venus", display: "Coming Soon" },
  { match: /mars/i, planet: "Mars", display: "Coming Soon" },
  { match: /saturn/i, planet: "Saturn", display: "Coming Soon" },
  { match: /uranus/i, planet: "Uranus", display: "Coming Soon" },
];

export function mapGameToPlanet(rawNameOrKey: string): { planet: string; gameName: string } {
  const s = String(rawNameOrKey || "").trim();
  for (const entry of KNOWN_GAME_PLANETS) {
    if (entry.match.test(s)) {
      return { planet: entry.planet, gameName: s || entry.display };
    }
  }
  return { planet: "Orbit", gameName: s || "Planet Game" };
}

export function sanitizeAvatarUrl(raw: unknown): string {
  const val = String(raw || "").trim();
  if (!val) return "";
  if (val.startsWith("data:image/") && val.length <= 8192) return val;
  try {
    const parsed = new URL(val);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString().slice(0, 512);
    }
  } catch {
    // Allow single short emoji avatar
    if (Array.from(val).length <= 2) return val;
  }
  return "";
}

function pickFirst(row: Record<string, unknown>, candidates: string[]): unknown {
  for (const c of candidates) {
    if (row[c] !== undefined && row[c] !== null && row[c] !== "") {
      return row[c];
    }
  }
  return undefined;
}

function pickColumnName(columns: Set<string>, candidates: string[]): string | null {
  for (const c of candidates) {
    if (columns.has(c)) return c;
  }
  return null;
}

function sanitizeProfileDto(
  raw: Record<string, unknown>,
  fallbackUserId: string
): PlanetGamesProfileDTO {
  const id = String(
    pickFirst(raw, ["planetUserId", "planet_user_id", "user_id", "id", "sub", "uid"]) ||
      fallbackUserId
  ).slice(0, 128);
  const username = String(
    pickFirst(raw, ["username", "handle", "preferred_username", "gamer_tag", "slug"]) || ""
  ).slice(0, 80);
  const displayName = String(
    pickFirst(raw, ["displayName", "display_name", "name", "full_name", "nickname"]) ||
      username ||
      "Planet Explorer"
  ).slice(0, 80);
  const avatarUrl = sanitizeAvatarUrl(
    pickFirst(raw, ["avatarUrl", "avatar_url", "avatar", "picture", "icon_url"])
  );
  const bio = String(pickFirst(raw, ["bio", "tagline", "about", "status_text"]) || "").slice(0, 240);
  const role = String(pickFirst(raw, ["role", "tier", "account_tier"]) || "member").slice(0, 40);
  const createdRaw = pickFirst(raw, ["createdAt", "created_at", "joined_at"]);
  const createdAt = createdRaw ? String(createdRaw).slice(0, 40) : null;

  return {
    planetUserId: id,
    username,
    displayName,
    avatarUrl,
    bio,
    role,
    createdAt,
  };
}

function sanitizeGameDto(raw: Record<string, unknown>, idx: number): PlanetGamesGameDTO {
  const rawName = String(
    pickFirst(raw, ["gameName", "game_name", "project_name", "title", "name", "game_key", "game_id"]) ||
      `Game ${idx + 1}`
  ).slice(0, 80);
  const gameKey = String(
    pickFirst(raw, ["gameKey", "game_key", "game_slug", "game_id", "slug"]) ||
      rawName.toLowerCase().replace(/[^a-z0-9]+/g, "_")
  ).slice(0, 64);

  const mapped = mapGameToPlanet(`${raw.planet || ""} ${gameKey} ${rawName}`);
  const explicitPlanet = String(pickFirst(raw, ["planet", "planet_name"]) || "").trim();
  const planet = explicitPlanet || mapped.planet;

  const id = String(pickFirst(raw, ["id", "account_id", "game_account_id"]) || `${gameKey}_${idx}`).slice(0, 80);
  const status = String(pickFirst(raw, ["status", "connection_status", "state"]) || "active").slice(0, 32);
  const accountHandle = String(
    pickFirst(raw, ["accountHandle", "account_handle", "in_game_name", "gamer_tag", "handle", "username"]) ||
      ""
  ).slice(0, 80);

  const levelRaw = Number(pickFirst(raw, ["level", "rank_level", "xp_level"]));
  const achRaw = Number(pickFirst(raw, ["achievementsCount", "achievements_count", "achievements"]));
  const playRaw = Number(pickFirst(raw, ["playtimeMinutes", "playtime_minutes", "minutes_played"]));
  const lastPlayedRaw = pickFirst(raw, ["lastPlayedAt", "last_played_at", "updated_at", "created_at"]);

  return {
    id,
    gameKey,
    gameName: rawName,
    planet,
    status,
    accountHandle,
    level: Number.isFinite(levelRaw) ? levelRaw : null,
    achievementsCount: Number.isFinite(achRaw) ? achRaw : null,
    playtimeMinutes: Number.isFinite(playRaw) ? playRaw : null,
    lastPlayedAt: lastPlayedRaw ? String(lastPlayedRaw).slice(0, 40) : null,
  };
}

export function loadPlanetGamesConfigFromEnv(
  overrides?: Partial<PlanetGamesConfig>
): PlanetGamesConfig {
  return {
    supabaseUrl: String(
      overrides?.supabaseUrl ??
        process.env.PLANET_GAMES_SUPABASE_URL ??
        "https://oozcqaftxxbduifyxqpo.supabase.co"
    )
      .trim()
      .replace(/\/+$/, ""),
    supabaseAnonKey: String(
      overrides?.supabaseAnonKey ?? process.env.PLANET_GAMES_SUPABASE_ANON_KEY ?? ""
    ).trim(),
    supabaseServiceRoleKey: String(
      overrides?.supabaseServiceRoleKey ?? process.env.PLANET_GAMES_SUPABASE_SERVICE_ROLE_KEY ?? ""
    ).trim(),
    oauthClientId: String(
      overrides?.oauthClientId ?? process.env.PLANET_GAMES_OAUTH_CLIENT_ID ?? ""
    ).trim(),
    oauthClientSecret: String(
      overrides?.oauthClientSecret ?? process.env.PLANET_GAMES_OAUTH_CLIENT_SECRET ?? ""
    ).trim(),
    oauthAuthorizeUrl: String(
      overrides?.oauthAuthorizeUrl ?? process.env.PLANET_GAMES_OAUTH_AUTHORIZE_URL ?? ""
    ).trim(),
    oauthTokenUrl: String(
      overrides?.oauthTokenUrl ?? process.env.PLANET_GAMES_OAUTH_TOKEN_URL ?? ""
    ).trim(),
    oauthUserinfoUrl: String(
      overrides?.oauthUserinfoUrl ?? process.env.PLANET_GAMES_OAUTH_USERINFO_URL ?? ""
    ).trim(),
    oauthRevokeUrl: String(
      overrides?.oauthRevokeUrl ?? process.env.PLANET_GAMES_OAUTH_REVOKE_URL ?? ""
    ).trim(),
    profilesTableOverride: String(
      overrides?.profilesTableOverride ?? process.env.PLANET_GAMES_PROFILES_TABLE ?? ""
    ).trim(),
    gamesTableOverride: String(
      overrides?.gamesTableOverride ?? process.env.PLANET_GAMES_GAMES_TABLE ?? ""
    ).trim(),
    linksTableOverride: String(
      overrides?.linksTableOverride ?? process.env.PLANET_GAMES_LINKS_TABLE ?? ""
    ).trim(),
    requestTimeoutMs: overrides?.requestTimeoutMs ?? 6000,
  };
}

export function createPlanetGamesClient(
  store: PlanetGamesStore,
  configInput?: Partial<PlanetGamesConfig>
) {
  const cfg = loadPlanetGamesConfigFromEnv(configInput);
  let schemaCache: DiscoveredSchema | null = null;

  function getRestApiKey(): string {
    return cfg.supabaseServiceRoleKey || cfg.supabaseAnonKey || "";
  }

  function getCapabilities() {
    const oauthConfigured = Boolean(
      cfg.oauthAuthorizeUrl && cfg.oauthTokenUrl && cfg.oauthClientId
    );
    const databaseConfigured = Boolean(cfg.supabaseUrl && getRestApiKey());
    return {
      supabaseUrl: cfg.supabaseUrl,
      oauthConfigured,
      databaseConfigured,
      userinfoConfigured: Boolean(cfg.oauthUserinfoUrl),
      revokeConfigured: Boolean(cfg.oauthRevokeUrl),
    };
  }

  async function timedFetch(url: string, init: RequestInit): Promise<globalThis.Response> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), cfg.requestTimeoutMs);
    try {
      return await fetch(url, { ...init, signal: ctrl.signal });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Network failure";
      throw new PlanetGamesApiError(
        `Planet Games service is currently unreachable (${msg}). AppsHub features continue normally.`,
        503,
        "PLANET_GAMES_UNAVAILABLE"
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async function inspectSchema(bearerToken?: string): Promise<DiscoveredSchema> {
    const now = Date.now();
    if (schemaCache && now - schemaCache.fetchedAtMs < 5 * 60 * 1000) {
      return schemaCache;
    }

    const apiKey = getRestApiKey();
    if (!cfg.supabaseUrl || !apiKey) {
      return {
        fetchedAtMs: now,
        profilesTable: null,
        gamesTable: null,
        linksTable: null,
      };
    }

    const authBearer = cfg.supabaseServiceRoleKey || bearerToken || apiKey;
    const resp = await timedFetch(`${cfg.supabaseUrl}/rest/v1/`, {
      method: "GET",
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${authBearer}`,
        Accept: "application/openapi+json, application/json",
      },
    });

    if (!resp.ok) {
      return {
        fetchedAtMs: now,
        profilesTable: null,
        gamesTable: null,
        linksTable: null,
      };
    }

    const doc = (await resp.json().catch(() => null)) as {
      definitions?: Record<string, { properties?: Record<string, unknown> }>;
      components?: { schemas?: Record<string, { properties?: Record<string, unknown> }> };
    } | null;

    const defs = doc?.definitions || doc?.components?.schemas || {};
    const tableList: DiscoveredTableMeta[] = Object.entries(defs).map(([name, schema]) => ({
      name,
      columns: new Set(Object.keys(schema?.properties || {})),
    }));

    const pickTable = (override: string, preferredNames: string[]): DiscoveredTableMeta | null => {
      if (override) {
        const match = tableList.find((t) => t.name === override);
        if (match) return match;
        return { name: override, columns: new Set() };
      }
      for (const candidate of preferredNames) {
        const match = tableList.find((t) => t.name.toLowerCase() === candidate.toLowerCase());
        if (match) return match;
      }
      return null;
    };

    const discovered: DiscoveredSchema = {
      fetchedAtMs: now,
      profilesTable: pickTable(cfg.profilesTableOverride, [
        "platform_profiles",
        "planet_profiles",
        "profiles",
        "user_profiles",
        "accounts",
      ]),
      gamesTable: pickTable(cfg.gamesTableOverride, [
        "game_accounts",
        "planet_game_accounts",
        "user_games",
        "connected_games",
        "game_profiles",
        "games",
      ]),
      linksTable: pickTable(cfg.linksTableOverride, [
        "account_links",
        "app_connections",
        "oauth_connections",
        "connected_apps",
        "external_links",
      ]),
    };

    schemaCache = discovered;
    return discovered;
  }

  async function ensureActiveAccessToken(
    conn: PlanetGamesConnectionRecord
  ): Promise<PlanetGamesConnectionRecord> {
    if (conn.revoked || !conn.accessToken) {
      throw new PlanetGamesApiError(
        "Planet Games connection has been revoked. Please reconnect your Planet Games account.",
        401,
        "PLANET_GAMES_REVOKED",
        true
      );
    }

    const isExpiring = conn.expiresAtMs > 0 && Date.now() >= conn.expiresAtMs - 15_000;
    if (!isExpiring) return conn;

    if (!conn.refreshToken || !cfg.oauthTokenUrl || !cfg.oauthClientId) {
      throw new PlanetGamesApiError(
        "Planet Games authorization expired. Please reconnect your Planet Games account.",
        401,
        "PLANET_GAMES_TOKEN_EXPIRED",
        true
      );
    }

    const params = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: conn.refreshToken,
      client_id: cfg.oauthClientId,
    });
    if (cfg.oauthClientSecret) {
      params.set("client_secret", cfg.oauthClientSecret);
    }

    const resp = await timedFetch(cfg.oauthTokenUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: params.toString(),
    });

    if (resp.status === 400 || resp.status === 401 || resp.status === 403) {
      store.markRevoked(conn.appshubUserKey);
      throw new PlanetGamesApiError(
        "Planet Games refresh token is no longer valid. Please reconnect your Planet Games account.",
        401,
        "PLANET_GAMES_TOKEN_REVOKED",
        true
      );
    }

    if (!resp.ok) {
      throw new PlanetGamesApiError(
        "Planet Games authorization refresh failed temporarily.",
        503,
        "PLANET_GAMES_REFRESH_FAILED"
      );
    }

    const body = (await resp.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
    };

    if (!body.access_token) {
      store.markRevoked(conn.appshubUserKey);
      throw new PlanetGamesApiError(
        "Planet Games did not return a renewed access token. Please reconnect.",
        401,
        "PLANET_GAMES_TOKEN_EXPIRED",
        true
      );
    }

    const expiresInSec = Number(body.expires_in) || 3600;
    const nextScopes = body.scope ? normalizeAllowedScopes(body.scope) : conn.scopes;
    const updated = store.updateTokens(conn.appshubUserKey, {
      accessToken: body.access_token,
      refreshToken: body.refresh_token || conn.refreshToken,
      expiresAtMs: Date.now() + expiresInSec * 1000,
      scopes: nextScopes.length > 0 ? nextScopes : conn.scopes,
      revoked: false,
    });

    return updated || conn;
  }

  async function fetchUserInfoWithAccessToken(
    accessToken: string
  ): Promise<PlanetGamesProfileDTO> {
    if (!accessToken) {
      throw new PlanetGamesApiError("Missing access token.", 401, "PLANET_GAMES_UNAUTHORIZED", true);
    }

    // Primary: configured OAuth UserInfo endpoint
    if (cfg.oauthUserinfoUrl) {
      const resp = await timedFetch(cfg.oauthUserinfoUrl, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/json",
        },
      });
      if (resp.status === 401 || resp.status === 403) {
        throw new PlanetGamesApiError(
          "Planet Games access token was rejected or revoked.",
          401,
          "PLANET_GAMES_REVOKED",
          true
        );
      }
      if (!resp.ok) {
        throw new PlanetGamesApiError(
          `Planet Games userinfo error (${resp.status}).`,
          resp.status >= 500 ? 503 : resp.status,
          "PLANET_GAMES_USERINFO_ERROR"
        );
      }
      const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
      const nestedUser =
        data.profile && typeof data.profile === "object"
          ? (data.profile as Record<string, unknown>)
          : data;
      const merged = { ...data, ...nestedUser };
      const resolvedId = String(
        pickFirst(merged, ["sub", "planetUserId", "planet_user_id", "user_id", "id"]) || ""
      ).trim();
      if (!resolvedId) {
        throw new PlanetGamesApiError(
          "Planet Games userinfo did not return a canonical user ID.",
          502,
          "PLANET_GAMES_INVALID_USERINFO"
        );
      }
      return sanitizeProfileDto(merged, resolvedId);
    }

    // Fallback: Planet Games Supabase Auth `/auth/v1/user` if anon/service key exists
    const apiKey = getRestApiKey();
    if (cfg.supabaseUrl && apiKey) {
      const resp = await timedFetch(`${cfg.supabaseUrl}/auth/v1/user`, {
        method: "GET",
        headers: {
          apikey: apiKey,
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/json",
        },
      });
      if (resp.status === 401 || resp.status === 403) {
        throw new PlanetGamesApiError(
          "Planet Games token is invalid or revoked.",
          401,
          "PLANET_GAMES_REVOKED",
          true
        );
      }
      if (resp.ok) {
        const userObj = (await resp.json().catch(() => ({}))) as {
          id?: string;
          created_at?: string;
          user_metadata?: Record<string, unknown>;
        };
        if (userObj?.id) {
          const meta = userObj.user_metadata || {};
          return sanitizeProfileDto(
            {
              id: userObj.id,
              username: meta.username || meta.preferred_username,
              display_name: meta.display_name || meta.full_name || meta.name,
              avatar_url: meta.avatar_url || meta.picture,
              created_at: userObj.created_at,
            },
            userObj.id
          );
        }
      }
    }

    throw new PlanetGamesApiError(
      "Planet Games user verification endpoint is not configured.",
      503,
      "PLANET_GAMES_UNCONFIGURED"
    );
  }

  function requireScope(conn: PlanetGamesConnectionRecord, needed: PlanetScope) {
    if (!conn.scopes.includes(needed)) {
      throw new PlanetGamesApiError(
        `Missing required Planet Games scope "${needed}". Please reconnect and authorize "${needed}".`,
        403,
        "PLANET_GAMES_INSUFFICIENT_SCOPE"
      );
    }
  }

  async function queryPostgrestForUser(
    table: DiscoveredTableMeta,
    planetUserId: string,
    userAccessToken: string,
    userColCandidates: string[]
  ): Promise<Record<string, unknown>[] | null> {
    const apiKey = getRestApiKey();
    if (!cfg.supabaseUrl || !apiKey) return null;

    const filterCol =
      (table.columns.size > 0 && pickColumnName(table.columns, userColCandidates)) ||
      userColCandidates[0];

    const url = new URL(`${cfg.supabaseUrl}/rest/v1/${encodeURIComponent(table.name)}`);
    url.searchParams.set(filterCol, `eq.${planetUserId}`);
    url.searchParams.set("select", "*");
    url.searchParams.set("limit", "50");

    const authToken = cfg.supabaseServiceRoleKey || userAccessToken;
    const resp = await timedFetch(url.toString(), {
      method: "GET",
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${authToken}`,
        Accept: "application/json",
      },
    });

    if (resp.status === 401 || resp.status === 403) {
      if (!cfg.supabaseServiceRoleKey) {
        throw new PlanetGamesApiError(
          "Planet Games authorization expired or revoked.",
          401,
          "PLANET_GAMES_REVOKED",
          true
        );
      }
      return null;
    }

    if (!resp.ok) return null;
    const rows = (await resp.json().catch(() => null)) as unknown;
    return Array.isArray(rows) ? (rows as Record<string, unknown>[]) : null;
  }

  async function getProfile(connInput: PlanetGamesConnectionRecord): Promise<PlanetGamesProfileDTO> {
    requireScope(connInput, "profile:read");
    const conn = await ensureActiveAccessToken(connInput);

    // 1) Verify live token against UserInfo / Auth endpoint when available
    let liveProfile: PlanetGamesProfileDTO | null = null;
    if (cfg.oauthUserinfoUrl || (cfg.supabaseUrl && getRestApiKey())) {
      try {
        liveProfile = await fetchUserInfoWithAccessToken(conn.accessToken);
      } catch (err) {
        if (err instanceof PlanetGamesApiError && err.status === 401) {
          store.markRevoked(conn.appshubUserKey);
          throw err;
        }
        if (err instanceof PlanetGamesApiError && err.code === "PLANET_GAMES_UNAVAILABLE") {
          throw err;
        }
      }
    }

    // 2) Enrich from Planet Games database profiles table if configured & accessible
    const schema = await inspectSchema(conn.accessToken);
    if (schema.profilesTable) {
      try {
        const rows = await queryPostgrestForUser(
          schema.profilesTable,
          conn.planetUserId,
          conn.accessToken,
          ["user_id", "id", "planet_user_id", "account_id", "uid"]
        );
        if (rows && rows[0]) {
          const dbProfile = sanitizeProfileDto(rows[0], conn.planetUserId);
          liveProfile = {
            ...(liveProfile || dbProfile),
            ...dbProfile,
            planetUserId: conn.planetUserId,
          };
        }
      } catch (err) {
        if (err instanceof PlanetGamesApiError && err.status === 401) {
          store.markRevoked(conn.appshubUserKey);
          throw err;
        }
      }
    }

    if (!liveProfile) {
      throw new PlanetGamesApiError(
        "Unable to fetch live Planet Games profile. Verify Planet Games configuration.",
        503,
        "PLANET_GAMES_PROFILE_UNAVAILABLE"
      );
    }

    store.updateTokens(conn.appshubUserKey, {
      lastVerifiedAtMs: Date.now(),
      cachedProfile: liveProfile,
    });

    return liveProfile;
  }

  async function getGames(connInput: PlanetGamesConnectionRecord): Promise<{
    games: PlanetGamesGameDTO[];
    ecosystem: PlanetEcosystemEntry[];
  }> {
    requireScope(connInput, "games:read");
    const conn = await ensureActiveAccessToken(connInput);

    // Ensure token hasn't been revoked upstream before returning game data
    if (cfg.oauthUserinfoUrl) {
      try {
        await fetchUserInfoWithAccessToken(conn.accessToken);
      } catch (err) {
        if (err instanceof PlanetGamesApiError && err.status === 401) {
          store.markRevoked(conn.appshubUserKey);
          throw err;
        }
        if (err instanceof PlanetGamesApiError && err.code === "PLANET_GAMES_UNAVAILABLE") {
          throw err;
        }
      }
    }

    // 1) Try dedicated OAuth games resource endpoint if configured adjacent to userinfo
    const apiKey = getRestApiKey();
    if (cfg.oauthUserinfoUrl && !apiKey) {
      const gamesEndpoint = cfg.oauthUserinfoUrl.replace(/\/userinfo\/?$/i, "/games");
      if (gamesEndpoint !== cfg.oauthUserinfoUrl) {
        const resp = await timedFetch(gamesEndpoint, {
          method: "GET",
          headers: {
            Authorization: `Bearer ${conn.accessToken}`,
            Accept: "application/json",
          },
        });
        if (resp.status === 401 || resp.status === 403) {
          store.markRevoked(conn.appshubUserKey);
          throw new PlanetGamesApiError(
            "Planet Games token was rejected or revoked.",
            401,
            "PLANET_GAMES_REVOKED",
            true
          );
        }
        if (resp.ok) {
          const payload = (await resp.json().catch(() => ({}))) as {
            games?: Record<string, unknown>[];
          };
          const rawGames = Array.isArray(payload)
            ? (payload as Record<string, unknown>[])
            : Array.isArray(payload?.games)
            ? payload.games
            : [];
          return {
            games: rawGames.map((g, i) => sanitizeGameDto(g, i)),
            ecosystem: PLANET_ECOSYSTEM,
          };
        }
      }
    }

    // 2) Inspect & query Planet Games Supabase tables non-destructively
    const schema = await inspectSchema(conn.accessToken);
    if (schema.gamesTable) {
      try {
        const rows = await queryPostgrestForUser(
          schema.gamesTable,
          conn.planetUserId,
          conn.accessToken,
          ["user_id", "planet_user_id", "account_id", "owner_id", "profile_id"]
        );
        if (rows) {
          return {
            games: rows.map((g, i) => sanitizeGameDto(g, i)),
            ecosystem: PLANET_ECOSYSTEM,
          };
        }
      } catch (err) {
        if (err instanceof PlanetGamesApiError && err.status === 401) {
          store.markRevoked(conn.appshubUserKey);
          throw err;
        }
        throw err;
      }
    }

    // Also try standard OAuth games endpoint if REST key is set AND userinfo exists
    if (cfg.oauthUserinfoUrl) {
      const gamesEndpoint = cfg.oauthUserinfoUrl.replace(/\/userinfo\/?$/i, "/games");
      if (gamesEndpoint !== cfg.oauthUserinfoUrl) {
        const resp = await timedFetch(gamesEndpoint, {
          method: "GET",
          headers: {
            Authorization: `Bearer ${conn.accessToken}`,
            Accept: "application/json",
          },
        });
        if (resp.status === 401 || resp.status === 403) {
          store.markRevoked(conn.appshubUserKey);
          throw new PlanetGamesApiError(
            "Planet Games token was rejected or revoked.",
            401,
            "PLANET_GAMES_REVOKED",
            true
          );
        }
        if (resp.ok) {
          const payload = (await resp.json().catch(() => ({}))) as {
            games?: Record<string, unknown>[];
          };
          const rawGames = Array.isArray(payload)
            ? (payload as Record<string, unknown>[])
            : Array.isArray(payload?.games)
            ? payload.games
            : [];
          return {
            games: rawGames.map((g, i) => sanitizeGameDto(g, i)),
            ecosystem: PLANET_ECOSYSTEM,
          };
        }
      }
    }

    return { games: [], ecosystem: PLANET_ECOSYSTEM };
  }

  async function recordLinkInPlanetDatabaseBestEffort(conn: PlanetGamesConnectionRecord) {
    const apiKey = getRestApiKey();
    if (!cfg.supabaseUrl || !apiKey) return;
    try {
      const schema = await inspectSchema(conn.accessToken);
      if (!schema.linksTable || schema.linksTable.columns.size === 0) return;

      const cols = schema.linksTable.columns;
      const row: Record<string, unknown> = {};
      const userCol = pickColumnName(cols, ["user_id", "planet_user_id", "profile_id"]);
      const appCol = pickColumnName(cols, ["app_key", "app_id", "provider", "service"]);
      const extCol = pickColumnName(cols, ["external_user_id", "appshub_user_key", "subject"]);
      const extNameCol = pickColumnName(cols, ["external_username", "appshub_username", "username"]);
      const scopeCol = pickColumnName(cols, ["scopes", "scope"]);
      const statusCol = pickColumnName(cols, ["status", "state"]);

      if (!userCol || !appCol) return;
      row[userCol] = conn.planetUserId;
      row[appCol] = "appshub";
      if (extCol) row[extCol] = conn.appshubUserKey;
      if (extNameCol) row[extNameCol] = conn.appshubUsername;
      if (scopeCol) row[scopeCol] = conn.scopes.join(" ");
      if (statusCol) row[statusCol] = "active";

      const authToken = cfg.supabaseServiceRoleKey || conn.accessToken;
      await timedFetch(`${cfg.supabaseUrl}/rest/v1/${encodeURIComponent(schema.linksTable.name)}`, {
        method: "POST",
        headers: {
          apikey: apiKey,
          Authorization: `Bearer ${authToken}`,
          "Content-Type": "application/json",
          Prefer: "resolution=merge-duplicates,return=minimal",
        },
        body: JSON.stringify(row),
      });
    } catch {
      // Non-destructive best-effort sync only
    }
  }

  async function revokeUpstreamToken(conn: PlanetGamesConnectionRecord): Promise<boolean> {
    if (!cfg.oauthRevokeUrl || (!conn.accessToken && !conn.refreshToken)) {
      return false;
    }
    try {
      const tokenToRevoke = conn.refreshToken || conn.accessToken;
      const params = new URLSearchParams({ token: tokenToRevoke });
      if (cfg.oauthClientId) params.set("client_id", cfg.oauthClientId);
      if (cfg.oauthClientSecret) params.set("client_secret", cfg.oauthClientSecret);

      const resp = await timedFetch(cfg.oauthRevokeUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body: params.toString(),
      });
      return resp.ok;
    } catch {
      return false;
    }
  }

  return {
    config: cfg,
    getCapabilities,
    inspectSchema,
    ensureActiveAccessToken,
    fetchUserInfoWithAccessToken,
    getProfile,
    getGames,
    recordLinkInPlanetDatabaseBestEffort,
    revokeUpstreamToken,
  };
}

export type PlanetGamesClient = ReturnType<typeof createPlanetGamesClient>;
