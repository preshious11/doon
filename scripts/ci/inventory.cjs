const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { migrations, demand, safeFailure } = require('../release/contract.cjs');
const { allFixtureFiles, verifyFixtureSource } = require('../../supabase/dev/fixture-diagnostics');
function inventory(root = process.cwd()) {
  const files = fs.readdirSync(root + '/supabase/tests').filter(f => f.endsWith('.sql')).sort();
  const bodies = new Set(); const failed = [];
  for (const file of files) {
    try { demand(allFixtureFiles.has(file), 'fixture_not_registered'); verifyFixtureSource(file, fs.readFileSync(root + '/supabase/tests/' + file, 'utf8'), bodies); }
    catch { failed.push(file); }
  }
  for (const file of allFixtureFiles.keys()) if (!files.includes(file)) failed.push(file);
  return { status: failed.length ? 'failed' : 'passed', discoveredFiles: files.length, invalidFiles: [...new Set(failed)] };
}
function checkOrder(base) {
  const list = migrations(process.cwd());
  if (!base) return list;
  demand(/^[a-f0-9]{40}$/.test(base), 'base_sha_required');
  const old = execFileSync('git', ['ls-tree', '-r', '--name-only', base, 'supabase/migrations'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean);
  const max = old.map(f => f.split('/').pop().slice(0, 14)).sort().at(-1) || '';
  for (const file of old) {
    const name = file.split('/').pop(); const found = list.find(m => m.file === name);
    demand(found, 'historical_migration_removed');
    const { hash } = require('../release/contract.cjs');
    demand(hash(execFileSync('git', ['show', base + ':' + file], { encoding: 'utf8' }).replace(/\r\n/g, '\n')) === found.sha256, 'historical_migration_changed');
  }
  for (const m of list) if (!old.includes('supabase/migrations/' + m.file)) demand(m.version > max, 'migration_not_forward');
  return list;
}
if (require.main === module) {
  try {
    const list = checkOrder(process.env.BASE_SHA);
    console.log(JSON.stringify({ check: 'migrations', status: 'passed', count: list.length }));
    const result = inventory(); console.log(JSON.stringify({ check: 'fixture-inventory', ...result }));
    if (result.status !== 'passed') process.exitCode = 1;
  } catch (e) { console.error(JSON.stringify({ status: 'failed', code: safeFailure(e) })); process.exitCode = 1; }
}
module.exports = { inventory, checkOrder };
