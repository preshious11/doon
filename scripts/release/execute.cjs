const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { Client } = require('pg');
const { SHA, demand, hash, verifyManifest, approval, pending, safeFailure } = require('./contract.cjs');
const { connection, identity } = require('./connection.cjs');
const github = require('./github.cjs');
const { schedulerPlan, verifyScheduler } = require('./scheduler.cjs');

async function history(client, plan) {
  const ledger = await client.query('select version, sha256, statements_sha256 from doon_release.migrations order by version');
  const actual = await client.query('select version, statements from supabase_migrations.schema_migrations order by version');
  demand(JSON.stringify(ledger.rows.map(r => r.version)) === JSON.stringify(actual.rows.map(r => r.version)), 'unattested_migration_history');
  actual.rows.forEach((row, i) => demand(Array.isArray(row.statements)
    && hash(JSON.stringify(row.statements.map(s => s.replace(/\r\n/g, '\n')))) === ledger.rows[i].statements_sha256, 'deployed_statements_drift'));
  return pending(plan, ledger.rows);
}
async function containment(client) {
  const { rows: [r] } = await client.query(`select current_setting('cron.launch_active_jobs',true)='off' as stopped,
    not exists(select from cron.job_run_details where status='running') as drained,
    not exists(select from net.http_request_queue) as empty`);
  demand(r?.stopped === true && r.drained === true && r.empty === true, 'workers_not_contained');
}
async function migrate(client, root, plan, sourceSha, beforeCommit = async () => {}) {
  for (const item of plan) {
    const sql = fs.readFileSync(path.join(root, 'supabase/migrations', item.file), 'utf8').replace(/\r\n/g, '\n');
    demand(hash(sql) === item.sha256, 'migration_content_drift');
    await client.query('begin');
    try {
      await client.query("set local lock_timeout='20s'");
      await client.query(sql);
      await beforeCommit(item);
      await client.query('insert into supabase_migrations.schema_migrations(version,name,statements) values($1,$2,$3)', [item.version, item.file.slice(15, -4), [sql]]);
      await client.query('insert into doon_release.migrations(version,sha256,source_sha,statements_sha256) values($1,$2,$3,$4)', [item.version, item.sha256, sourceSha, hash(JSON.stringify([sql]))]);
      await client.query('commit');
    } catch (error) { await client.query('rollback').catch(() => {}); throw error; }
  }
}
function command(binary, args, env, cwd, runner = spawnSync) {
  const result = runner(binary, args, { env, cwd, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024, shell: false });
  demand(!result.error && result.status === 0, 'deployment_command_failed');
  return result.stdout;
}
function cliEnvironment(env) {
  demand(env.SUPABASE_ACCESS_TOKEN && env.DENO_NO_UPDATE_CHECK === '1', 'deployment_tool_configuration_required');
  // DB passwords, GitHub credentials and provider secrets never enter the CLI child.
  return { PATH: env.PATH, HOME: env.HOME, USERPROFILE: env.USERPROFILE, SystemRoot: env.SystemRoot,
    SUPABASE_ACCESS_TOKEN: env.SUPABASE_ACCESS_TOKEN, DENO_NO_UPDATE_CHECK: '1' };
}
function toolsReady(root, a, env, run = command) {
  const childEnv = cliEnvironment(env);
  demand(a.toolCredentialSha256 === hash(env.SUPABASE_ACCESS_TOKEN), 'tool_credential_scope_mismatch');
  demand(run('supabase', ['--version'], childEnv, root).trim() === '2.20.12', 'supabase_cli_version_mismatch');
}
async function deployEdges(root, a, m, env, run = command) {
  const childEnv = cliEnvironment(env);
  toolsReady(root, a, env, run);
  for (const f of m.functions) run('supabase', ['functions', 'deploy', f.name, '--use-api', '--project-ref', a.projectRef], childEnv, root);
  const listed = JSON.parse(run('supabase', ['functions', 'list', '--project-ref', a.projectRef, '--output', 'json'], childEnv, root));
  demand(Array.isArray(listed), 'function_evidence_invalid');
  return m.functions.map(f => {
    const remote = listed.find(r => r.slug === f.name);
    demand(remote?.status === 'ACTIVE' && Number.isInteger(remote.version) && remote.verify_jwt === true, 'function_not_verified');
    return { name: f.name, sourceHash: f.sha256, deployedVersion: remote.version };
  });
}
async function verifyDeployment(client, a, m, fetcher = fetch) {
  demand((await history(client, m.migrations)).length === 0, 'migration_verification_failed');
  await containment(client);
  const { rows: [r] } = await client.query(`select to_regprocedure('public.accept_terms(text)') is not null as legal,
    to_regprocedure('public.submit_ready_pushes()') is not null as push,
    exists(select from pg_extension where extname='pg_net') as net,
    exists(select from pg_extension where extname='pg_cron') as cron`);
  demand(r?.legal && r.push && r.net && r.cron, 'schema_verification_failed');
  for (const f of m.functions) {
    // Invalid credentials must be rejected by the gateway before worker code executes.
    const response = await fetcher('https://' + a.projectRef + '.supabase.co/functions/v1/' + f.name,
      { method: 'POST', redirect: 'error', headers: { Authorization: 'Bearer invalid-release-probe' }, signal: AbortSignal.timeout(15000) });
    demand(response.status === 401, 'edge_auth_verification_failed');
  }
}
async function release({ root, manifest: m, approved: a, environment, env, deps = {} }) {
  const digest = verifyManifest(root, m, m.sourceSha);
  approval(a, environment, digest, m.sourceSha);
  demand(/^[1-9][0-9]*$/.test(env.GITHUB_RUN_ID || ''), 'run_identity_required');
  await (deps.toolsReady || toolsReady)(root, a, env);
  const gate = await (deps.verifyGate || github.verifyGate)(env, environment, m.sourceSha, digest, a);
  const config = connection(a, env);
  const client = new (deps.Client || Client)(config);
  let deployment;
  const api = deps.api || github.request;
  try {
    await client.connect();
    await (deps.identity || identity)(client, a, config.user);
    const { rows: [lock] } = await client.query('select pg_try_advisory_lock(109,1) as locked');
    demand(lock?.locked === true, 'release_already_running');
    await containment(client);
    const plan = await history(client, m.migrations);
    const steps = schedulerPlan(root, a, plan);
    await verifyScheduler(client, a, a.scheduler);
    deployment = await api(env, '/deployments', 'POST', { ref: m.sourceSha, task: 'doon-release', auto_merge: false,
      required_contexts: [], environment, production_environment: environment === 'production',
      payload: { manifestSha256: digest, runId: Number(env.GITHUB_RUN_ID) } });
    await api(env, '/deployments/' + deployment.id + '/statuses', 'POST', { state: 'in_progress' });
    await migrate(client, root, plan, m.sourceSha, async item => {
      await containment(client);
      await verifyScheduler(client, a, steps.find(step => step.version === item.version));
    });
    const functions = await (deps.deployEdges || deployEdges)(root, a, m, env);
    await client.query("notify pgrst, 'reload schema'");
    await (deps.verifyDeployment || verifyDeployment)(client, a, m);
    await verifyScheduler(client, a, steps.at(-1) || a.scheduler);
    const evidence = { format: 1, status: 'passed', sourceSha: m.sourceSha, manifestSha256: digest,
      environment, runId: Number(env.GITHUB_RUN_ID), runAttempt: Number(env.GITHUB_RUN_ATTEMPT), ...gate, manifest: m, functions,
      coverage: { schema: 'passed', edgeAuthentication: 'passed', workers: 'contained', realtime: 'unsupported', deviceFlows: 'unsupported' } };
    await api(env, '/deployments/' + deployment.id + '/statuses', 'POST', { state: 'success', auto_inactive: false });
    return evidence;
  } catch (error) {
    if (deployment) await api(env, '/deployments/' + deployment.id + '/statuses', 'POST', { state: 'failure' }).catch(() => {});
    throw error;
  } finally { await client.end(); }
}
async function main(env = process.env) {
  let sourceSha;
  try {
    // The draft disables direct execution as well as both Actions jobs.
    const deploymentEnabled = false;
    demand(deploymentEnabled, 'deployment_disabled');
    demand(process.argv.length === 5, 'usage_release_root_manifest_environment');
    const [, , root, file, environment] = process.argv;
    demand(env.DOON_RELEASE_APPROVAL, 'independent_approval_required');
    const m = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (SHA.test(m.sourceSha || '')) sourceSha = m.sourceSha;
    const approved = JSON.parse(env.DOON_RELEASE_APPROVAL);
    const evidence = await release({ root: path.resolve(root), manifest: m, approved, environment, env });
    console.log(JSON.stringify(evidence));
  } catch (error) {
    const failure = JSON.stringify({ status: 'failed', sourceSha, code: safeFailure(error) });
    console.log(failure); console.error(failure); process.exitCode = 1;
  }
}
if (require.main === module) void main();
module.exports = { history, containment, migrate, command, cliEnvironment, toolsReady, deployEdges, verifyDeployment, release };
