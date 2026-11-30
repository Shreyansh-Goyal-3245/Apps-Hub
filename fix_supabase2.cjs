const fs = require('fs');
let c = fs.readFileSync('C:\\Projects\\Kilo\\Workspaces\\Apps Hub\\src\\supabaseSync.ts', 'utf8');

// First, update the import
c = c.replace(
  "import { ensureSupabaseReady, supabase } from './supabaseClient';",
  "import { ensureSupabaseReady, initSupabaseClient } from './supabaseClient';"
);

// Add getClient helper after imports
c = c.replace(
  "import { ensureSupabaseReady, initSupabaseClient } from './supabaseClient';",
  "import { ensureSupabaseReady, initSupabaseClient } from './supabaseClient';\n\nlet _clientCache: ReturnType<typeof initSupabaseClient> | null = null;\nasync function getClient() {\n  if (_clientCache) return _clientCache;\n  await ensureSupabaseReady();\n  _clientCache = await initSupabaseClient();\n  return _clientCache;\n}"
);

// Replace all 'await ensureSupabaseReady();' with nothing (client is obtained lazily)
// But keep the call to ensure tables are ready where needed
c = c.replace(/await ensureSupabaseReady\(\);\n\s*/g, '');

// Replace all 'supabase.' with 'await getClient().'
c = c.replace(/supabase\./g, '(await getClient()).');

// Fix 'void (await getClient()).removeChannel' - need to handle this
c = c.replace(/void \(await getClient\(\)\)\.removeChannel/g, '(async () => { const c = await getClient(); c.removeChannel');

// Fix the subscribe functions that use channels
c = c.replace(/export function subscribeUserSocialRealtime\(/, 'export async function subscribeUserSocialRealtime(');
c = c.replace(/: \(\) => void\) \{/, ': Promise<() => void> {');

c = c.replace(/export function subscribeOnlineAppsRealtime\(/, 'export async function subscribeOnlineAppsRealtime(');
// The second one will be caught by the same pattern but let's be more specific

fs.writeFileSync('C:\\Projects\\Kilo\\Workspaces\\Apps Hub\\src\\supabaseSync.ts', c);
console.log('Transform complete');