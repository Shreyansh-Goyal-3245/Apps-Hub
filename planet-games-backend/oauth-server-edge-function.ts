/**
 * Reference Supabase Edge Function for Planet Games OAuth 2.0 + PKCE (S256).
 * Deploy on Planet Games project (oozcqaftxxbduifyxqpo.supabase.co) if Planet Games
 * does not already expose /authorize, /token, /userinfo, and /revoke endpoints.
 *
 * Uses Supabase Auth for user consent and service_role inside the Edge Function only.
 */

// deno-lint-ignore-file no-explicit-any
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const ALLOWED_SCOPES = new Set(["profile:read", "games:read"]);

async function sha256Base64Url(value: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function randomToken(bytes = 32): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return btoa(String.fromCharCode(...arr))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export async function handlePlanetOAuthRequest(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname.replace(/.*\/planet-oauth/, "");

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(supabaseUrl, serviceKey);

  // POST /token — exchange PKCE authorization code or refresh_token
  if (req.method === "POST" && path === "/token") {
    const body = new URLSearchParams(await req.text());
    const grantType = body.get("grant_type");
    const clientId = body.get("client_id") || "";

    if (grantType === "authorization_code") {
      const code = body.get("code") || "";
      const redirectUri = body.get("redirect_uri") || "";
      const codeVerifier = body.get("code_verifier") || "";
      const codeHash = await sha256Base64Url(code);

      const { data: row } = await admin
        .from("pg_oauth_codes")
        .select("*")
        .eq("code_hash", codeHash)
        .eq("client_id", clientId)
        .is("consumed_at", null)
        .maybeSingle();

      if (!row || row.redirect_uri !== redirectUri || new Date(row.expires_at).getTime() <= Date.now()) {
        return Response.json({ error: "invalid_grant" }, { status: 400 });
      }

      const expectedChallenge = await sha256Base64Url(codeVerifier);
      if (expectedChallenge !== row.code_challenge) {
        return Response.json({ error: "invalid_grant", error_description: "PKCE mismatch" }, { status: 400 });
      }

      await admin
        .from("pg_oauth_codes")
        .update({ consumed_at: new Date().toISOString() })
        .eq("code_hash", codeHash);

      const accessToken = randomToken(32);
      const refreshToken = randomToken(32);
      const scopes = (row.scopes as string[]).filter((s) => ALLOWED_SCOPES.has(s));

      await admin.from("pg_oauth_tokens").insert({
        client_id: clientId,
        user_id: row.user_id,
        access_token_hash: await sha256Base64Url(accessToken),
        refresh_token_hash: await sha256Base64Url(refreshToken),
        scopes,
        expires_at: new Date(Date.now() + 3600 * 1000).toISOString(),
      });

      return Response.json({
        access_token: accessToken,
        refresh_token: refreshToken,
        token_type: "Bearer",
        expires_in: 3600,
        scope: scopes.join(" "),
      });
    }

    return Response.json({ error: "unsupported_grant_type" }, { status: 400 });
  }

  // POST /revoke — revoke access/refresh token
  if (req.method === "POST" && path === "/revoke") {
    const body = new URLSearchParams(await req.text());
    const token = body.get("token") || "";
    const hash = await sha256Base64Url(token);
    await admin
      .from("pg_oauth_tokens")
      .update({ revoked_at: new Date().toISOString() })
      .or(`access_token_hash.eq.${hash},refresh_token_hash.eq.${hash}`);
    return Response.json({ ok: true });
  }

  // GET /userinfo — returns profile fields ONLY if profile:read is granted
  if (req.method === "GET" && path === "/userinfo") {
    const authHeader = req.headers.get("authorization") || "";
    const accessToken = authHeader.replace(/^Bearer\s+/i, "").trim();
    const tokenHash = await sha256Base64Url(accessToken);

    const { data: tok } = await admin
      .from("pg_oauth_tokens")
      .select("*")
      .eq("access_token_hash", tokenHash)
      .is("revoked_at", null)
      .maybeSingle();

    if (!tok || new Date(tok.expires_at).getTime() <= Date.now()) {
      return Response.json({ error: "invalid_token" }, { status: 401 });
    }
    if (!(tok.scopes as string[]).includes("profile:read")) {
      return Response.json({ error: "insufficient_scope" }, { status: 403 });
    }

    const { data: authUser } = await admin.auth.admin.getUserById(tok.user_id);
    const meta = (authUser?.user?.user_metadata || {}) as Record<string, any>;
    return Response.json({
      sub: tok.user_id,
      username: meta.username || "",
      display_name: meta.display_name || meta.name || "Planet Explorer",
      avatar_url: meta.avatar_url || "",
      role: "member",
    });
  }

  return Response.json({ error: "not_found" }, { status: 404 });
}
