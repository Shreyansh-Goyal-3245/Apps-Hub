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
  "import { ensureSupabaseReady, initSupabaseClient } from './supabaseClient';\n\nasync function getClient() {\n  await ensureSupabaseReady();\n  return initSupabaseClient();\n}"
);

// Replace all 'await ensureSupabaseReady();' followed by supabase usage
// Pattern: await ensureSupabaseReady();\n  const ... = await supabase
// Replace with: const client = await getClient();\n  const ... = await client

// We need to handle each function separately to avoid variable redeclaration
// Simple approach: replace all 'supabase.' with 'client.' but first ensure client is declared

// Step 1: Replace 'await ensureSupabaseReady();' with 'const client = await getClient();'
// But only where supabase is used after it
c = c.replace(/await ensureSupabaseReady\(\);\n  const /g, 'const client = await getClient();\n  const ');
c = c.replace(/await ensureSupabaseReady\(\);\n  await supabase\./g, 'const client = await getClient();\n  await client.');
c = c.replace(/await ensureSupabaseReady\(\);\n  const \{ data, error \} = await supabase/g, 'const client = await getClient();\n  const { data, error } = await client');
c = c.replace(/await ensureSupabaseReady\(\);\n  const \{ data: ([a-zA-Z]+), error: ([a-zA-Z]+) \} = await supabase/g, 'const client = await getClient();\n  const { data: $1, error: $2 } = await client');
c = c.replace(/await ensureSupabaseReady\(\);\n  const \{ error: ([a-zA-Z]+) \} = await supabase/g, 'const client = await getClient();\n  const { error: $1 } = await client');
c = c.replace(/await ensureSupabaseReady\(\);\n  const \{ error \} = await supabase/g, 'const client = await getClient();\n  const { error } = await client');

// Also handle cases without 'await ensureSupabaseReady()' but with direct supabase usage
c = c.replace(/\n  const \{ data, error \} = await supabase/g, '\n  const client = await getClient();\n  const { data, error } = await client');
c = c.replace(/\n  const \{ data: ([a-zA-Z]+), error: ([a-zA-Z]+) \} = await supabase/g, '\n  const client = await getClient();\n  const { data: $1, error: $2 } = await client');
c = c.replace(/\n  const \{ error: ([a-zA-Z]+) \} = await supabase/g, '\n  const client = await getClient();\n  const { error: $1 } = await client');
c = c.replace(/\n  const \{ error \} = await supabase/g, '\n  const client = await getClient();\n  const { error } = await client');
c = c.replace(/\n  await supabase\./g, '\n  const client = await getClient();\n  await client.');
c = c.replace(/\n  const .* = await supabase\./g, '\n  const client = await getClient();\n  const $1 = await client.');

// Replace remaining 'supabase.' with 'client.' (but this is risky - only do where client is in scope)
// Better: replace all supabase. with client. and let TS catch scope issues
c = c.replace(/supabase\./g, 'client.');

// Also fix 'void supabase.removeChannel' -> 'void client.removeChannel'
c = c.replace(/void supabase\.removeChannel/g, 'void client.removeChannel');

// Fix subscribeUserSocialRealtime return type
c = c.replace(/export function subscribeUserSocialRealtime\(/, 'export async function subscribeUserSocialRealtime(');
c = c.replace(/: \(\) => void\) \{/, ': Promise<() => void> {');

// Fix subscribeOnlineAppsRealtime return type
c = c.replace(/export function subscribeOnlineAppsRealtime\(/, 'export async function subscribeOnlineAppsRealtime(');
c = c.replace(/: \(\) => void\) \{/, ': Promise<() => void> {');

fs.writeFileSync('C:\\Projects\\Kilo\\Workspaces\\Apps Hub\\src\\supabaseSync.ts', c);
console.log('Transform complete');