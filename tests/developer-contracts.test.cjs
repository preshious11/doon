const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function checkArtifact(artifact, generated = ['export type Database = {}\n', 'export type Database = {}\n']) {
  const module = { exports: {} };
  const dependencies = {
    'node:fs': { existsSync: () => artifact !== undefined, readFileSync: () => artifact },
    '../release/contract.cjs': { demand: (condition, reason) => { if (!condition) throw new Error(reason); } },
    './postgres-vault.cjs': { ciContainerLabels: () => [] },
  };
  vm.runInNewContext(fs.readFileSync('scripts/ci/database-types.cjs', 'utf8'), {
    module, require: (name) => dependencies[name],
  });
  let runs = 0;
  module.exports.verifyDatabaseTypes(args => {
    if (args[0] === 'inspect') return 'a'.repeat(64);
    assert.ok(args.includes('--network=none'));
    assert.ok(args.some(value => value.endsWith('/var/run/postgresql,readonly')));
    return generated[runs++];
  }, 'synthetic');
  assert.equal(runs, 2);
}

test('database type drift fails on a missing or edited artifact and on unstable generation', () => {
  const artifact = 'export type Database = {}\n';
  checkArtifact(artifact.replace('\n', '\r\n'));
  assert.throws(() => checkArtifact(undefined), /database_types_out_of_date/);
  assert.throws(() => checkArtifact(artifact + '// edited'), /database_types_out_of_date/);
  assert.throws(() => checkArtifact(artifact, [artifact, artifact + ' ']), /database_type_generation_not_deterministic/);
});

test('developer documentation links resolve and public and Edge environment names stay documented', () => {
  const docs = ['README.md', 'Docs/ARCHITECTURE.md', 'Docs/ENVIRONMENT.md', 'Docs/EGRESS_AUDIT.md'];
  for (const file of docs) {
    for (const [, target] of fs.readFileSync(file, 'utf8').matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^(https?:|#)/.test(target)) continue;
      assert.ok(fs.existsSync(path.resolve(path.dirname(file), target.split('#')[0])), file + ' links to ' + target);
    }
  }

  const files = (root) => fs.readdirSync(root, { recursive: true })
    .filter(file => /\.tsx?$/.test(file)).map(file => fs.readFileSync(path.join(root, file), 'utf8'));
  const publicNames = new Set(files('src').flatMap(source => [...source.matchAll(/process\.env\.(EXPO_PUBLIC_\w+)/g)].map(match => match[1])));
  const example = new Set([...fs.readFileSync('.env.example', 'utf8').matchAll(/^(\w+)=/gm)].map(match => match[1]));
  assert.deepEqual(example, publicNames);
  const environment = fs.readFileSync('Docs/ENVIRONMENT.md', 'utf8');
  const edgeNames = files('supabase/functions').flatMap(source => [...source.matchAll(/Deno\.env\.get\('([A-Z_]+)'\)/g)].map(match => match[1]));
  for (const name of [...publicNames, ...edgeNames]) assert.ok(environment.includes('`' + name + '`'), name);
});
