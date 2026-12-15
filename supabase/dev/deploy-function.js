// Deploys the run-pipeline edge function after taking a backup. Run only after the change has passed its tests.
//   node supabase/dev/deploy-function.js
// Rollback: check out the previous commit of supabase/functions/run-pipeline and run this again.
const path = require('path');
const { spawnSync } = require('child_process');
const root = path.join(__dirname, '..', '..');
const backup = spawnSync(process.execPath, [path.join(__dirname, 'backup.js'), '--label', 'before-deploy', '--force'], { stdio: 'inherit' });
if (backup.status !== 0) { console.error('backup failed; nothing was deployed'); process.exit(1); }
const deploy = spawnSync('npx', ['supabase', 'functions', 'deploy', 'run-pipeline', '--use-api', '--project-ref', 'etiqisoxcvfiokptdfyd'], { cwd: root, stdio: 'inherit', shell: true });
process.exit(deploy.status ?? 1);
