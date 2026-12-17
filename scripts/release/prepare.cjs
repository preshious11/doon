const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { demand, SHA, verifyManifest, safeFailure } = require('./contract.cjs');
try {
  const env = process.env;
  demand(SHA.test(env.RELEASE_SHA || '') && env.GITHUB_REF === 'refs/heads/main', 'immutable_main_release_required');
  const root = process.argv[2];
  const actual = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  demand(actual === env.RELEASE_SHA, 'checkout_sha_mismatch');
  execFileSync('git', ['merge-base', '--is-ancestor', actual, 'origin/main'], { cwd: root, stdio: 'ignore' });
  const m = JSON.parse(env.DOON_RELEASE_MANIFEST);
  verifyManifest(root, m, actual);
  fs.writeFileSync(process.argv[3], JSON.stringify(m), { mode: 0o600, flag: 'wx' });
} catch (e) { console.error(safeFailure(e)); process.exitCode = 1; }
