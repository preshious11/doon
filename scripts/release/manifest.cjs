// Generate offline, then independently review the JSON and its digest before approving a release.
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { manifest, hash, safeFailure, demand } = require('./contract.cjs');
try {
  const root = process.argv[2] || process.cwd();
  const compatibility = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
  demand(!execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).trim(), 'clean_source_required');
  const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  const result = manifest(root, sha, compatibility);
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  process.stderr.write('Manifest SHA256: ' + hash(JSON.stringify(result)) + '\n');
} catch (e) { console.error(safeFailure(e)); process.exitCode = 1; }
