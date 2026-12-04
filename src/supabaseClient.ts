import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export function getSupabaseUrl(): string {
  return String(import.meta.env.VITE_SUPABASE_URL || 'https://csgqsbzgdhlipftufyoi.supabase.co').trim();
}

export function getSupabaseKey(): string {
  return String(
    import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
      import.meta.env.VITE_SUPABASE_ANON_KEY ||
      'sb_publishable_Yj5FWpfG5m8BCi7-yJM2hQ_hdzlhiIM'
  ).trim();
}

export const SUPABASE_URL = getSupabaseUrl();
export const SUPABASE_KEY = getSupabaseKey();

// Initialize with a dummy client that will be replaced by ensureSupabaseReady
// This avoids null checks throughout the codebase
let _supabaseInstance: SupabaseClient = createClient(
  SUPABASE_URL || 'https://placeholder.supabase.co',
  SUPABASE_KEY || 'placeholder-key',
  {
    auth: { persistSession: false, autoRefreshToken: false },
    realtime: { params: { eventsPerSecond: 10 } },
  }
);

export function getSupabaseClient(): SupabaseClient {
  return _supabaseInstance;
}

export let isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_KEY);

let initPromise: Promise<boolean> | null = null;

export async function ensureSupabaseReady(): Promise<boolean> {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      const resp = await fetch('/api/supabase-config', { cache: 'no-store' });
      if (resp.ok) {
        const cfg = (await resp.json()) as {
          url?: string;
          key?: string;
          anonKey?: string;
        };
        const remoteUrl = String(cfg?.url || '').trim();
        const remoteKey = String(cfg?.key || cfg?.anonKey || '').trim();
        if (remoteUrl && remoteKey) {
          _supabaseInstance = createClient(remoteUrl, remoteKey, {
            auth: { persistSession: false, autoRefreshToken: false },
            realtime: { params: { eventsPerSecond: 10 } },
          });
        }
        isSupabaseConfigured = Boolean((remoteUrl || SUPABASE_URL) && (remoteKey || SUPABASE_KEY));
      }
    } catch {
      // Keep default/env client config cleanly
    }
    return isSupabaseConfigured;
  })();

  return initPromise;
}

export async function initSupabaseClient(): Promise<SupabaseClient> {
  await ensureSupabaseReady();
  return _supabaseInstance;
}

export default _supabaseInstance;
