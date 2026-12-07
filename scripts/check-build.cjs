// Refuses to print the build command unless the tree is clean, the branch is main, HEAD carries a tag and HEAD equals origin/main.
//   node scripts/check-build.cjs [preview|production]
const { execSync } = require('node:child_process');
const sh = (c) => execSync(c, { encoding: 'utf8' }).trim();
const profile = process.argv[2] || 'preview';
const fail = (m) => { console.error('NO BUILD COMMAND: ' + m); process.exit(1); };
if (sh('git status --porcelain')) fail('the working tree has uncommitted changes:\n' + sh('git status --short'));
if (sh('git rev-parse --abbrev-ref HEAD') !== 'main') fail('you are not on main');
try { sh('git fetch -q origin'); } catch { fail('could not reach origin to compare'); }
if (sh('git rev-parse HEAD') !== sh('git rev-parse origin/main')) fail('main is not the same as origin/main');
const tags = sh('git tag --points-at HEAD');
if (!tags) fail('HEAD has no tag');
console.log(`Clean tree on main at ${sh('git rev-parse --short HEAD')}, tagged ${tags.split('\n').join(', ')}.`);
console.log(`npx eas-cli build --platform android --profile ${profile} --non-interactive`);
