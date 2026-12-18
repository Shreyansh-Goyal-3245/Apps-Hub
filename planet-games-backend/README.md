# Planet Games Backend Reference Blueprint

This folder contains **non-destructive** reference files for the shared Planet Games Supabase project (`https://oozcqaftxxbduifyxqpo.supabase.co`).

Because no Planet Games API keys or OAuth 2.0 endpoints were present in the runtime environment during integration, AppsHub's Planet Games client adapts automatically to Planet Games' existing schema via PostgREST OpenAPI inspection and configurable environment variables, and requires OAuth 2.0 Authorization Code + PKCE endpoints on Planet Games.

## What Already Exists vs. What May Be Needed on Planet Games

1. **Inspect existing tables first** on `https://oozcqaftxxbduifyxqpo.supabase.co` — do **not** drop or reset existing platform profile, game account, or link tables.
2. If Planet Games does not yet expose OAuth 2.0 Authorization Code + PKCE endpoints (`/authorize`, `/token`, `/userinfo`, `/revoke`):
   - Review `oauth_schema_additions.sql` (uses `CREATE TABLE IF NOT EXISTS` only for OAuth client/code/token tables; never alters or drops existing tables).
   - Deploy `oauth-server-edge-function.ts` as a Supabase Edge Function (`planet-oauth`) on `oozcqaftxxbduifyxqpo.supabase.co`.
3. Register both AppsHub redirect URIs on the Planet Games OAuth client (`appshub-web`):
   - Development: `https://ais-dev-iyyfmanejlq5utudjb6sfw-4707544596.asia-southeast1.run.app/api/planet-games/oauth/callback`
   - Shared / Production: `https://ais-pre-iyyfmanejlq5utudjb6sfw-4707544596.asia-southeast1.run.app/api/planet-games/oauth/callback`
4. Configure AppsHub server secrets (`PLANET_GAMES_*`) using `.env.example`.
