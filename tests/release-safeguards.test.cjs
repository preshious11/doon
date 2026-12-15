const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const yaml = require('js-yaml');
const { spawnSync } = require('node:child_process');
const { generateKeyPairSync, sign } = require('node:crypto');
const { Buffer } = require('node:buffer');
const c = require('../scripts/release/contract.cjs');
const { connection, identity } = require('../scripts/release/connection.cjs');
const { verifyGate } = require('../scripts/release/github.cjs');
const { migrate, history, containment, deployEdges, release } = require('../scripts/release/execute.cjs');
const { verifyRestore } = require('../supabase/dev/restore-check');
const { backup } = require('../supabase/dev/backup');
const { checkBackups } = require('../supabase/dev/check-backups');
const { schedulerPlan, verifyScheduler } = require('../scripts/release/scheduler.cjs');
const { inventory } = require('../scripts/ci/inventory.cjs');
const { appEnvironment } = require('../scripts/release/app-environment.cjs');
const sha = 'a'.repeat(40), digest = 'b'.repeat(64), pin = Array(32).fill('AA').join(':');
const compatibility = { applicationVersion: '1.0.0', runtime: 'native-build', ota: false,
  rollout: ['drain-workers', 'refresh-schema'], review: 'review-109' };
function approved() { return { enabled: true, environment: 'staging', sourceSha: sha, manifestSha256: digest,
  expiresAt: new Date(Date.now() + 3600000).toISOString(), projectRef: 's'.repeat(20), productionProjectRef: 'p'.repeat(20),
  clusterIdentity: '11111111-1111-1111-1111-111111111111', productionClusterIdentity: '22222222-2222-2222-2222-222222222222',
  isolationReview: true, authReview: true, syntheticAccountsOnly: true, egressContained: true, schedulerContained: true,
  recoveryVerified: true, compatibilityReviewed: true, recoveryEvidence: digest, applicationId: 'com.preshious11.doon.staging',
  externalDestinations: [], gatewayJwtVerification: true, toolCredentialSha256: c.hash('synthetic-token'),
  database: { host: 'db.' + 's'.repeat(20) + '.supabase.co', port: 5432, name: 'postgres', migrationRole: 'doon_migration', backupRole: 'doon_backup', fingerprint256: pin,
    migrationCredentialSha256: c.hash('synthetic-deploy-secret'), backupCredentialSha256: c.hash('synthetic-backup-secret') } }; }
const env = { DOON_DEPLOY_PASSWORD: 'synthetic-deploy-secret', DOON_BACKUP_PASSWORD: 'synthetic-backup-secret',
  GITHUB_REF: 'refs/heads/main', GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_SHA: sha, GITHUB_RUN_ID: '11',
  GITHUB_RUN_ATTEMPT: '1', GITHUB_REPOSITORY: 'example/doon', GITHUB_REPOSITORY_ID: '123' };
const invoker = "select value from public.operator_settings where key='pipeline_endpoint'";
const jobs = [{ jobname: 'run-pipeline-edge', command: 'select invoke_run_pipeline()', database: 'postgres' }];
const scheduler = { endpoint: 'https://' + 's'.repeat(20) + '.supabase.co/functions/v1/run-pipeline',
  invokerSha256: c.hash(invoker), jobsSha256: c.hash(JSON.stringify(jobs)), containmentEvidenceSha256: digest };
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'doon109-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'supabase/migrations'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'supabase/migrations/20261212000100_example.sql'), 'select 1;\n');
  for (const name of c.FUNCTIONS) {
    fs.mkdirSync(path.join(dir, 'supabase/functions', name), { recursive: true });
    fs.writeFileSync(path.join(dir, 'supabase/functions', name, 'index.ts'), 'export {};\n');
  }
  return dir;
}
test('PR workflow has read-only token, no secrets, no privileged trigger or persistent credentials', () => {
  const text = fs.readFileSync('.github/workflows/validate.yml', 'utf8'); const w = yaml.load(text);
  assert.deepEqual(w.permissions, { contents: 'read' }); assert.ok(w.on.pull_request !== undefined || Object.hasOwn(w.on, 'pull_request'));
  assert.ok(!Object.hasOwn(w.on, 'pull_request_target')); assert.doesNotMatch(text, /secrets\.|self-hosted|continue-on-error|persist-credentials: true/);
  for (const job of Object.values(w.jobs)) for (const step of job.steps) if (step.uses) assert.match(step.uses, /@[a-f0-9]{40}$/);
  assert.match(text, /npm test/); assert.match(text, /inventory.cjs/); assert.match(text, /postgres.cjs/); assert.match(text, /deno@2\.9\.9 check --frozen /);
});
test('deployment workflows require manual protected environments, explicit enablement and serialize without cancellation', () => {
  for (const target of ['staging','production']) {
    const text = fs.readFileSync('.github/workflows/deploy-' + target + '.yml', 'utf8'); const w = yaml.load(text);
    assert.deepEqual(Object.keys(w.on), ['workflow_dispatch']); const j = w.jobs.release;
    assert.equal(j.environment, target); assert.equal(j.concurrency['cancel-in-progress'], false);
    assert.equal(j.if, '${{ false }}');
    assert.equal(j.concurrency.group, 'doon-release-' + target);
    assert.match(text, /DOON_DEPLOYMENTS_ENABLED/); assert.match(text, /refs\/heads\/main/);
    assert.deepEqual(j.permissions, { contents: 'read', actions: 'read', deployments: 'write' });
    for (const step of j.steps) if (step.uses) assert.match(step.uses, /@[a-f0-9]{40}$/);
  }
});
test('missing, disabled, expired and production-overlapping staging approval fails closed', () => {
  assert.throws(() => c.approval(null, 'staging', digest, sha));
  for (const patch of [{ enabled: false }, { expiresAt: '2000-01-01' }, { projectRef: 'p'.repeat(20) },
    { clusterIdentity: approved().productionClusterIdentity }, { egressContained: false }, { externalDestinations: ['https://provider.invalid'] },
    { recoveryVerified: false }, { authReview: false }, { applicationId: 'com.preshious11.doon' }, { sourceSha: 'c'.repeat(40) }]) {
    assert.throws(() => c.approval({ ...approved(), ...patch }, 'staging', digest, sha));
  }
  assert.equal(c.approval(approved(), 'staging', digest, sha).enabled, true);
});
test('manifest binds ordered migrations, both functions, source SHA and compatibility', t => {
  const root = fixture(t), m = c.manifest(root, sha, compatibility);
  assert.equal(c.verifyManifest(root, m, sha).length, 64);
  assert.throws(() => c.verifyManifest(root, m, 'c'.repeat(40)));
  fs.writeFileSync(path.join(root, 'supabase/functions/run-pipeline/index.ts'), 'changed');
  assert.throws(() => c.verifyManifest(root, m, sha));
});
test('duplicate migration versions and previously applied content drift are rejected', t => {
  const root = fixture(t), list = c.migrations(root);
  assert.deepEqual(c.pending(list, list), []);
  assert.throws(() => c.pending(list, [{ ...list[0], sha256: '0'.repeat(64) }]));
  fs.writeFileSync(path.join(root, 'supabase/migrations/20261212000100_duplicate.sql'), 'select 2');
  assert.throws(() => c.migrations(root));
});
test('rollout requirements represent pending ticket compatibility without allowing unsupported OTA', t => {
  const root = fixture(t);
  const full = { ...compatibility, rollout: [...compatibility.rollout, 'upgrade-clients', 'provision-roles', 'redact-history'] };
  assert.equal(c.manifest(root, sha, full).compatibility.rollout.length, 5);
  assert.throws(() => c.manifest(root, sha, { ...full, ota: true }));
  assert.throws(() => c.manifest(root, sha, { ...full, rollout: [] }));
});
test('fixture inventory mismatch causes failure without regenerating reviewed hashes', t => {
  const root = fixture(t);
  fs.cpSync('supabase/tests', path.join(root, 'supabase/tests'), { recursive: true });
  fs.appendFileSync(path.join(root, 'supabase/tests/19_terms.sql'), '\nselect 109;\n');
  const changed = inventory(root); assert.equal(changed.status, 'failed'); assert.ok(changed.invalidFiles.includes('19_terms.sql'));
  const current = inventory();
  const resultCli = spawnSync(process.execPath, ['scripts/ci/inventory.cjs'], { encoding: 'utf8' });
  assert.equal(resultCli.status, current.status === 'passed' ? 0 : 1);
});
test('connection configuration refuses insecure overrides, privileged users and wrong endpoints', () => {
  for (const e of [{ ...env, NODE_TLS_REJECT_UNAUTHORIZED: '0' }, { ...env, PGSSLMODE: 'disable' }, {}]) assert.throws(() => connection(approved(), e));
  const a = approved(); a.database.migrationRole = 'postgres'; assert.throws(() => connection(a, env));
  a.database.migrationRole = 'doon_migration'; a.database.host = 'db.' + 'p'.repeat(20) + '.supabase.co'; assert.throws(() => connection(a, env));
  const cfg = connection(approved(), env); assert.equal(cfg.ssl.rejectUnauthorized, true);
  assert.ok(cfg.ssl.checkServerIdentity(cfg.host, { subjectaltname: 'DNS:other.invalid', fingerprint256: pin }));
  assert.ok(cfg.ssl.checkServerIdentity(cfg.host, { subjectaltname: 'DNS:' + cfg.host, fingerprint256: 'wrong' }));
  assert.equal(cfg.ssl.checkServerIdentity(cfg.host, { subjectaltname: 'DNS:' + cfg.host, fingerprint256: pin }), undefined);
});
test('independent database identity and role boundaries cannot be bypassed', async () => {
  const a = approved(); const row = { environment: a.environment, project_ref: a.projectRef, cluster_identity: a.clusterIdentity,
    database: 'postgres', role: 'doon_migration', privileged: false, owns_identity: false, owner_login: false, mutable_identity: false, mutable_schema: false, owns_database: false };
  const client = { query: async sql => ({ rows: sql.includes('independent_owner') ? [{ independent_owner: true, mutable: false }] : [row] }), connection: { stream: { encrypted: true, authorized: true, getPeerCertificate: () => ({ fingerprint256: pin }) } } };
  await identity(client, a, row.role);
  for (const flag of ['privileged','owns_identity','owner_login','mutable_identity','mutable_schema','owns_database']) {
    row[flag] = true; await assert.rejects(identity(client, a, row.role)); row[flag] = false;
  }
  client.connection.stream.authorized = false; await assert.rejects(identity(client, a, row.role));
});
test('migration failure rolls back and never reaches later migrations', async t => {
  const root = fixture(t); const calls = [];
  const client = { query: async sql => { calls.push(sql); if (sql === 'select 1;\n') throw new Error('synthetic-secret private@example.test'); } };
  await assert.rejects(migrate(client, root, c.migrations(root), sha));
  assert.equal(calls.at(-1), 'rollback'); assert.ok(!calls.includes('commit'));
});
test('migration history requires both attested hashes and matching server version inventory', async t => {
  const list = c.migrations(fixture(t)); let call = 0;
  await assert.rejects(history({ query: async () => ({ rows: ++call === 1 ? list : [] }) }, list));
});
test('scheduler and request containment are mandatory', async () => {
  for (const row of [{ stopped: false, drained: true, empty: true }, { stopped: true, drained: false, empty: true }, { stopped: true, drained: true, empty: false }])
    await assert.rejects(containment({ query: async () => ({ rows: [row] }) }));
});
test('partial Edge deployment fails without marking success and strips unrelated credentials', async t => {
  const root = fixture(t), m = c.manifest(root, sha, compatibility); const calls = [];
  await assert.rejects(deployEdges(root, approved(), m, { ...env, SUPABASE_ACCESS_TOKEN: 'synthetic-token', DENO_NO_UPDATE_CHECK: '1' }, (_bin, args, childEnv) => {
    assert.equal(childEnv.DOON_DEPLOY_PASSWORD, undefined); assert.equal(childEnv.GH_TOKEN, undefined); calls.push(args);
    if (args[0] === '--version') return '2.20.12';
    if (args.includes('run-pipeline')) throw new Error('synthetic-token'); return '';
  }));
  assert.equal(calls.length, 3);
});
const repository = { id: 123, full_name: env.GITHUB_REPOSITORY };
const runIdentity = { repository, head_repository: repository, head_branch: 'main', head_sha: sha, run_attempt: 1 };
function workflowContent(file) { return fs.readFileSync('.github/workflows/' + file); }
function productionApproval(patch = {}, mutate = envelope => envelope) {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const workflowSha256 = c.hash(workflowContent('deploy-staging.yml'));
  const clusterIdentity = approved().clusterIdentity;
  const claims = { format: 1, repository: env.GITHUB_REPOSITORY, repositoryId: env.GITHUB_REPOSITORY_ID,
    workflowId: 102, workflowSha256, runId: 2, runAttempt: 1, sourceSha: sha, manifestSha256: digest,
    environment: 'staging', projectRef: 's'.repeat(20), clusterIdentity, outcome: 'passed', productionRunId: 11,
    productionRunAttempt: 1, issuedAt: Date.now() - 1000, expiresAt: Date.now() + 60000, ...patch };
  const bytes = Buffer.from(JSON.stringify(claims));
  return { projectRef: 'p'.repeat(20), clusterIdentity: approved().productionClusterIdentity,
    validationWorkflowSha256: c.hash(workflowContent('validate.yml')),
    stagingSigner: { publicKey: publicKey.export({ type: 'spki', format: 'pem' }),
      keySha256: c.hash(publicKey.export({ type: 'spki', format: 'der' })), workflowSha256, projectRef: claims.projectRef, clusterIdentity },
    stagingAttestation: mutate({ payload: bytes.toString('base64url'), signature: sign(null, bytes, privateKey).toString('base64url') }) };
}
function apiFor(overrides = {}) {
  return async (_env, route) => {
    if (Object.hasOwn(overrides, route)) return overrides[route];
    if (route === '/actions/runs/11') return { ...runIdentity, id: 11, event: 'workflow_dispatch', status: 'in_progress', path: '.github/workflows/deploy-production.yml' };
    if (route === '/actions/runs/11/approvals') return [{ state: 'approved', environments: [{ name: 'production' }] }];
    if (route === '/branches/main') return { protected: true };
    if (route.startsWith('/compare/')) return { status: 'identical', merge_base_commit: { sha } };
    if (route.endsWith('/deployment-branch-policies')) return { total_count: 1, branch_policies: [{ name: 'main', type: 'branch' }] };
    if (route.startsWith('/environments/')) return { can_admins_bypass: false, deployment_branch_policy: { custom_branch_policies: true }, protection_rules: [{ type: 'required_reviewers', reviewers: [{}], prevent_self_review: true }] };
    if (route.startsWith('/contents/')) {
      const path = route.slice(10).split('?')[0];
      return { path, encoding: 'base64', content: fs.readFileSync(path).toString('base64') };
    }
    if (route.startsWith('/actions/workflows/')) {
      const workflow = route.split('/')[3];
      const id = workflow === 'validate.yml' ? 1 : 2;
      const path = '.github/workflows/' + workflow;
      if (!route.includes('/runs?')) return { id: 100 + id, path };
      return { workflow_runs: [{ ...runIdentity, id, workflow_id: 100 + id, status: 'completed',
        conclusion: 'success', path, event: id === 1 ? 'push' : 'workflow_dispatch' }] };
    }
    if (route.includes('/jobs?')) {
      const run_id = Number(route.split('/')[3]);
      const names = run_id === 1 ? ['edge', 'offline', 'postgres'] : ['release'];
      return { total_count: names.length, jobs: names.map(name => ({ name, run_id, head_sha: sha, status: 'completed', conclusion: 'success' })) };
    }
    throw new Error('unexpected route');
  };
}
test('production requires successful validation, staging evidence and non-bypassable environment approval', async () => {
  const a = productionApproval();
  assert.equal((await verifyGate(env, 'production', sha, digest, a, apiFor())).stagingRun, 2);
  await assert.rejects(verifyGate({ ...env, GITHUB_REF: 'refs/heads/attacker' }, 'production', sha, digest, a, apiFor()));
  await assert.rejects(verifyGate(env, 'production', sha, digest, a, apiFor({ '/environments/production': { can_admins_bypass: true } })));
  await assert.rejects(verifyGate(env, 'production', sha, digest, { ...a, stagingAttestation: undefined }, apiFor()), /staging_attestation_required/);
  await assert.rejects(verifyGate(env, 'production', sha, digest, a, apiFor({ '/actions/runs/11/approvals': [] })));
  await assert.rejects(verifyGate(env, 'production', sha, 'c'.repeat(64), a, apiFor()), /staging_claim_mismatch/);
});
test('validation rejects incomplete jobs, wrong attempts, stale repositories and unapproved workflow revisions', async () => {
  const a = productionApproval();
  const route = '/actions/runs/1/attempts/1/jobs?per_page=100';
  const complete = await apiFor()(env, route);
  const gate = (overrides, approval = a) => verifyGate(env, 'production', sha, digest, approval, apiFor(overrides));
  await gate({});
  await assert.rejects(gate({ [route]: { total_count: 1, jobs: complete.jobs.slice(0, 1) } }), /required_jobs_incomplete/);
  for (const conclusion of ['skipped', 'failure', 'cancelled', 'timed_out']) {
    await assert.rejects(gate({ [route]: { ...complete, jobs: [{ ...complete.jobs[0], conclusion }, ...complete.jobs.slice(1)] } }), /required_jobs_incomplete/);
  }
  for (const wrong of [{ run_attempt: 2 }, { head_sha: 'c'.repeat(40) }, { run_id: 2 }]) {
    await assert.rejects(gate({ [route]: { ...complete, jobs: [{ ...complete.jobs[0], ...wrong }, ...complete.jobs.slice(1)] } }), /required_jobs_incomplete/);
  }
  const file = '/contents/.github/workflows/validate.yml?ref=' + sha;
  const reduced = { ...(await apiFor()(env, file)), content: Buffer.from('jobs: {offline: {}}').toString('base64') };
  await assert.rejects(gate({ [file]: reduced }), /workflow_revision_mismatch/);
  await assert.rejects(gate({}, { ...a, validationWorkflowSha256: '0'.repeat(64) }), /workflow_revision_mismatch/);
  const runs = '/actions/workflows/validate.yml/runs?head_sha=' + sha + '&branch=main&per_page=100';
  const original = (await apiFor()(env, runs)).workflow_runs[0];
  await assert.rejects(gate({ [runs]: { workflow_runs: [{ ...original, conclusion: 'failure' }, original] } }), /required_run_missing/);
  await assert.rejects(gate({ [runs]: { workflow_runs: [{ ...original, repository: { ...repository, id: 999 } }] } }), /required_run_missing/);
});
test('signed staging evidence rejects forgery, mismatched identity and replay', async () => {
  const gate = approval => verifyGate(env, 'production', sha, digest, approval, apiFor());
  const valid = productionApproval();
  await gate(valid);
  const forged = productionApproval({}, envelope => ({ ...envelope, signature: Buffer.alloc(64).toString('base64url') }));
  await assert.rejects(gate(forged), /staging_signature_invalid/);
  await assert.rejects(gate({ ...valid, stagingSigner: { ...valid.stagingSigner, keySha256: digest } }), /staging_trust_anchor_mismatch/);
  for (const patch of [{ repositoryId: '999' }, { workflowId: 999 }, { workflowSha256: digest }, { runId: 999 },
    { runAttempt: 2 }, { productionRunId: 12 }, { productionRunAttempt: 2 }, { outcome: 'failed' },
    { sourceSha: 'c'.repeat(40) }, { environment: 'production' }, { clusterIdentity: 'other' }]) {
    await assert.rejects(gate(productionApproval(patch)), /staging_claim_mismatch/);
  }
  await assert.rejects(gate(productionApproval({ issuedAt: Date.now() - 2000, expiresAt: Date.now() - 1000 })), /staging_attestation_expired/);
});
test('scheduler preflight rejects unsafe pending SQL and unverified egress before mutation', t => {
  const root = fixture(t), list = c.migrations(root);
  const a = { ...approved(), scheduler: { ...scheduler, pending: [{ ...scheduler, ...list[0] }] } };
  assert.equal(schedulerPlan(root, a, list).length, 1);
  assert.throws(() => schedulerPlan(root, { ...a, egressContained: false }, list), /scheduler_containment_unverified/);
  assert.throws(() => schedulerPlan(root, { ...a, schedulerContained: false }, list), /scheduler_containment_unverified/);
  fs.writeFileSync(path.join(root, 'supabase/migrations', list[0].file),
    "select 'https://etiqisoxcvfiokptdfyd.supabase.co/functions/v1/run-pipeline';");
  assert.throws(() => schedulerPlan(root, a, c.migrations(root)), /candidate_scheduler_production_destination/);
});
test('installed scheduler requires approved definition, job paths and staging configuration', async () => {
  const a = approved();
  const client = (definition, configured, installedJobs = jobs) => ({ query: async sql => ({
    rows: sql.includes('pg_get_functiondef') ? [{ definition }] : sql.includes('from cron.job') ? installedJobs : configured,
  }) });
  await verifyScheduler(client(invoker, [{ value: scheduler.endpoint }]), a, scheduler);
  await assert.rejects(verifyScheduler(client("select 'https://etiqisoxcvfiokptdfyd.supabase.co/functions/v1/run-pipeline'", []), a, scheduler), /scheduler_production_destination/);
  await assert.rejects(verifyScheduler(client(invoker, [], [{ ...jobs[0], command: "select 'etiqisoxcvfiokptdfyd'" }]), a, scheduler), /scheduler_production_destination/);
  await assert.rejects(verifyScheduler(client(invoker, []), a, scheduler), /scheduler_endpoint_mismatch/);
  await assert.rejects(verifyScheduler(client(invoker, [{ value: 'https://other.invalid' }]), a, scheduler), /scheduler_endpoint_mismatch/);
});
test('missing deployment tool configuration fails before opening a database connection', async t => {
  const root = fixture(t), m = c.manifest(root, sha, compatibility);
  let connected = false;
  class ForbiddenClient { constructor() { connected = true; } }
  await assert.rejects(release({ root, manifest: m, approved: { ...approved(), manifestSha256: c.hash(JSON.stringify(m)) },
    environment: 'staging', env, deps: { Client: ForbiddenClient } }));
  assert.equal(connected, false);
});
test('production cannot be enabled with missing independent integration acceptance', () => {
  const a = { ...approved(), environment: 'production', applicationId: 'com.preshious11.doon' };
  a.projectRef = a.productionProjectRef; a.clusterIdentity = a.productionClusterIdentity;
  assert.throws(() => c.approval(a, 'production', digest, sha));
  a.acceptance = { status: 'passed', evidenceSha256: digest, extensions: 'passed', realtime: 'passed', deviceFlows: 'passed', schemaCache: 'passed', recovery: 'passed' };
  assert.equal(c.approval(a, 'production', digest, sha).environment, 'production');
});
test('restore count mismatch and malformed inventories fail rather than returning success', async () => {
  const queries = [];
  const client = { query: async sql => { queries.push(sql); return { rows: sql.includes('pg_class') ? [{ schema: 'public', name: 'profiles' }] : [{ count: '1' }] }; } };
  const manifest = { format: 1, counts: [{ schema: 'public', name: 'profiles', count: '2' }] };
  await assert.rejects(verifyRestore(client, manifest)); assert.equal(queries.at(-1), 'rollback');
  manifest.counts[0].count = '1'; assert.equal((await verifyRestore(client, manifest)).status, 'passed');
  const slim = { ...manifest, mode: 'slim', excludedData: ['public.candles'] };
  const slimClient = { query: async sql => ({ rows: sql.includes('pg_class')
    ? [{ schema: 'public', name: 'profiles' }, { schema: 'public', name: 'candles' }]
    : [{ count: sql.includes('"candles"') ? '0' : '1' }] }) };
  assert.equal((await verifyRestore(slimClient, slim)).tables, 2);
  await assert.rejects(verifyRestore({ query: async () => ({ rows: [{ count: '1' }] }) }, slim), /restore_count_mismatch/);
  manifest.counts.push(manifest.counts[0]); await assert.rejects(verifyRestore(client, manifest));
});
test('retired deployment entry points fail closed, including synthetic secret arguments', () => {
  for (const file of ['apply-migration.js','deploy-function.js']) {
    const r = spawnSync(process.execPath, ['supabase/dev/' + file, 'postgres://secret:private@example.test'], { encoding: 'utf8' });
    assert.equal(r.status, 1); assert.doesNotMatch(r.stdout + r.stderr, /secret:private|example.test/);
  }
  const direct = spawnSync(process.execPath, ['scripts/release/execute.cjs', 'candidate', 'missing-manifest.json', 'production'], {
    encoding: 'utf8', env: { ...process.env, ENABLED: 'true', DOON_DEPLOYMENTS_ENABLED: 'true', DOON_RELEASE_APPROVAL: '{"enabled":true}' },
  });
  assert.equal(direct.status, 1);
  assert.match(direct.stderr, /deployment_disabled/);
  assert.doesNotMatch(direct.stderr, /missing-manifest/);
  assert.equal(c.safeFailure(new Error('token secret private@example.test')), 'release_failed');
});
test('staging has a separate backend, application identity and deep-link scheme', () => {
  const cfg = { name: 'Doon', scheme: 'doon', android: { package: 'com.preshious11.doon' } };
  const e = { DOON_APP_ENV: 'staging', DOON_STAGING_PROJECT_REF: 's'.repeat(20), DOON_PRODUCTION_PROJECT_REF: 'p'.repeat(20),
    EXPO_PUBLIC_SUPABASE_URL: 'https://' + 's'.repeat(20) + '.supabase.co', EXPO_PUBLIC_SUPABASE_KEY: 'sb_publishable_synthetic' };
  const result = appEnvironment(cfg, e); assert.equal(result.android.package, 'com.preshious11.doon.staging'); assert.equal(result.scheme, 'doon-staging');
  assert.throws(() => appEnvironment(cfg, { ...e, EXPO_PUBLIC_SUPABASE_URL: 'https://' + 'p'.repeat(20) + '.supabase.co' }));
  assert.throws(() => appEnvironment(cfg, { ...e, EXPO_PUBLIC_SUPABASE_KEY: 'sb_secret_private' }));
  assert.equal(appEnvironment(cfg, {}), cfg);
});
test('release lock contention and partial failure never publish successful deployment evidence', async t => {
  const root = fixture(t), m = c.manifest(root, sha, compatibility);
  const [item] = m.migrations;
  const a = { ...approved(), manifestSha256: c.hash(JSON.stringify(m)),
    scheduler: { ...scheduler, pending: [{ ...scheduler, ...item }] } };
  for (const mode of ['locked', 'migration', 'unsafe-scheduler-transaction', 'scheduler-change', 'edge', 'verification', 'success']) {
    const queries = [], states = []; let edges = 0, closed = false;
    class MockClient {
      async connect() {}
      async end() { closed = true; }
      async query(sql) {
        queries.push(sql);
        if (sql.includes('pg_try_advisory_lock')) return { rows: [{ locked: mode !== 'locked' }] };
        if (sql.includes('launch_active_jobs')) return { rows: [{ stopped: true, drained: true, empty: true }] };
        if (sql.includes('pg_get_functiondef')) return { rows: [{ definition: invoker }] };
        if (sql.includes('from cron.job order')) return { rows: jobs };
        if (sql.includes('from public.operator_settings')) {
          const changed = (mode === 'scheduler-change' && edges)
            || (mode === 'unsafe-scheduler-transaction' && queries.includes('begin'));
          return { rows: [{ value: changed ? 'https://changed.invalid' : scheduler.endpoint }] };
        }
        if (sql.startsWith('select version')) return { rows: [] };
        if (sql === 'select 1;\n' && mode === 'migration') throw new Error('synthetic-secret');
        return { rows: [] };
      }
    }
    const deps = { Client: MockClient, identity: async () => {}, toolsReady: async () => {}, verifyGate: async () => ({ validationRun: 1 }),
      api: async (_env, route, method, body) => { if (route.endsWith('/statuses')) states.push(body.state); return { id: 12 }; },
      deployEdges: async () => { edges++; if (mode === 'edge') throw new Error('private@example.test'); return []; },
      verifyDeployment: async () => { if (mode === 'verification') throw new Error('synthetic-response'); } };
    const operation = release({ root, manifest: m, approved: a, environment: 'staging', env, deps });
    if (mode === 'success') { assert.equal((await operation).status, 'passed'); assert.equal(states.at(-1), 'success'); }
    else { await assert.rejects(operation); assert.ok(!states.includes('success')); }
    if (['locked', 'migration', 'unsafe-scheduler-transaction'].includes(mode)) assert.equal(edges, 0);
    if (['migration', 'unsafe-scheduler-transaction'].includes(mode)) {
      assert.ok(queries.includes('rollback'));
      assert.ok(!queries.includes('commit'));
    }
    if (mode === 'locked') assert.equal(states.length, 0);
    assert.equal(closed, true);
  }
});
test('scheduled archive monitor verifies freshness, metadata and archive content', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'doon109-monitor-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const invoke = () => spawnSync(process.execPath, ['supabase/dev/check-backups.js', root, 'staging'], { encoding: 'utf8' });
  fs.mkdirSync(path.join(root, 'doon-prod-legacy'));
  assert.equal(invoke().status, 1);
  const dir = path.join(root, 'doon-backup-20261213T010000Z.private');
  fs.mkdirSync(dir);
  const file = path.join(dir, 'manifest.json'), dump = path.join(dir, 'database.dump');
  const now = Date.now(), contents = 'synthetic archive';
  const manifest = { format: 1, environment: 'staging', sourceSha: sha, archiveSha256: c.hash(contents),
    archiveBytes: contents.length, completedAt: new Date(now).toISOString(), includesVault: false,
    counts: [{ schema: 'public', name: 'test', count: '1' }] };
  const write = patch => fs.writeFileSync(file, JSON.stringify({ ...manifest, ...patch }));
  const check = (inspect = () => ({ tables: new Set(['public.test']), data: new Set(['public.test']) })) =>
    checkBackups(root, 'staging', now, inspect);
  await assert.rejects(check(), /backup_manifest_missing/);
  write({ counts: [] });
  await assert.rejects(check(), /backup_manifest_invalid/);
  write({});
  await assert.rejects(check(), /backup_dump_missing/);
  fs.writeFileSync(dump, 'truncated');
  await assert.rejects(check(), /backup_dump_corrupted/);
  fs.writeFileSync(dump, contents);
  await assert.rejects(check(() => false), /backup_dump_unreadable/);
  write({ completedAt: new Date(now - 37 * 3600000).toISOString() });
  await assert.rejects(check(), /backup_stale/);
  write({});
  assert.equal((await check()).status, 'passed');
  await assert.rejects(check(() => ({ tables: new Set(), data: new Set() })), /backup_archive_inventory_mismatch/);
  write({ mode: 'slim', excludedData: ['public.candles'] });
  assert.equal((await check(() => ({
    tables: new Set(['public.test', 'public.candles']), data: new Set(['public.test']),
  }))).mode, 'slim');
  await assert.rejects(check(() => ({
    tables: new Set(['public.test', 'public.candles']), data: new Set(['public.test', 'public.candles']),
  })), /backup_archive_inventory_mismatch/);
  // A real process invocation must reject a digest-matching file that pg_restore cannot parse.
  const corrupt = invoke();
  assert.equal(corrupt.status, 1);
  assert.match(corrupt.stderr, /backup_dump_unreadable/);
  assert.doesNotMatch(corrupt.stderr, /synthetic archive/);
});
test('backup counts and archive share one exported repeatable-read snapshot and omit credentials from output', async t => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'doon109-backup-')); t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const a = approved(), queries = [];
  const client = { connection: { stream: { encrypted: true, authorized: true, getPeerCertificate: () => ({ fingerprint256: pin }) } },
    query: async sql => {
      queries.push(sql);
      if (sql.includes('current_database()')) return { rows: [{ environment: a.environment, project_ref: a.projectRef, cluster_identity: a.clusterIdentity,
        database: 'postgres', role: 'doon_backup', privileged: false, bypass: true, owns_identity: false, owner_login: false, mutable_identity: false, mutable_schema: false, owns_database: false }] };
      if (sql.includes('as writable')) return { rows: [{ writable: false }] };
      if (sql.includes('pg_export_snapshot')) return { rows: [{ snapshot: '0001-0002-1' }] };
      if (sql.includes('pg_class')) return { rows: [{ schema: 'public', name: 'profiles' }, { schema: 'public', name: 'candles' }] };
      return { rows: [{ count: '1' }] };
    } };
  const prefix = path.join(parent, 'doon-backup-20261215T010000Z');
  const output = await backup(client, a, prefix, env, async (args, childEnv) => {
    assert.ok(args.includes('--snapshot=0001-0002-1')); assert.equal(childEnv.PGSSLMODE, 'verify-full');
    assert.ok(args.includes('--exclude-table-data=public.candles'));
    assert.equal(childEnv.GH_TOKEN, undefined); assert.ok(queries.includes('begin isolation level repeatable read read only'));
    assert.ok(!queries.includes('commit')); fs.writeFileSync(args.find(s => s.startsWith('--file=')).slice(7), 'synthetic-archive');
  });
  assert.equal(queries.at(-1), 'commit'); assert.equal(output.status, 'passed');
  const older = path.join(parent, 'doon-backup-20261215T030000Z.private');
  fs.mkdirSync(older);
  const recent = JSON.parse(fs.readFileSync(path.join(prefix + '.private', 'manifest.json'), 'utf8'));
  fs.writeFileSync(path.join(older, 'manifest.json'), JSON.stringify({
    ...recent, completedAt: new Date(Date.now() - 25 * 3600000).toISOString(),
  }));
  const second = path.join(parent, 'doon-backup-20261215T020000Z');
  assert.deepEqual(await backup(client, a, second, env, () => assert.fail('ran inside the backup window')),
    { status: 'skipped', reason: 'backup_within_24_hours' });
  const full = await backup(client, a, second, env, async args => {
    assert.ok(!args.some(s => s.startsWith('--exclude-table-data')));
    fs.writeFileSync(args.find(s => s.startsWith('--file=')).slice(7), 'synthetic-full-archive');
  }, { full: true, force: true });
  assert.equal(full.mode, 'full'); assert.equal(full.tables, 2);
  const evidence = JSON.parse(fs.readFileSync(path.join(second + '.private', 'manifest.json'), 'utf8'));
  assert.equal(evidence.forced, true); assert.equal(evidence.archiveBytes, 'synthetic-full-archive'.length);
  await assert.rejects(backup(client, a, path.join(parent, 'third'), { ...env, DOON_BACKUP_PASSWORD: 'wrong synthetic password' },
    () => assert.fail('forced dump bypassed validation'), { force: true }), /credential_scope_mismatch/);
  assert.doesNotMatch(JSON.stringify(output), /synthetic-backup-secret|private@example/);
});
test('real TLS handshakes reject untrusted chains and mismatched hostnames', async t => {
  const tls = require('node:tls');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'doon109-tls-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const binary = process.platform === 'win32' ? 'C:/Program Files/Git/usr/bin/openssl.exe' : 'openssl';
  const key = path.join(dir, 'key.pem'), cert = path.join(dir, 'cert.pem');
  const generated = spawnSync(binary, ['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,'-days','1','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost'], { stdio: 'ignore' });
  assert.equal(generated.status, 0, 'local TLS fixture generation required');
  const ca = fs.readFileSync(cert); const server = tls.createServer({ key: fs.readFileSync(key), cert: ca }, socket => socket.end());
  server.on('tlsClientError', () => {});
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); t.after(() => new Promise(resolve => server.close(resolve)));
  const connect = options => new Promise((resolve, reject) => {
    const socket = tls.connect({ host: '127.0.0.1', port: server.address().port, rejectUnauthorized: true, ...options });
    socket.once('error', reject); socket.once('secureConnect', () => { socket.end(); resolve(); });
  });
  await assert.rejects(connect({ servername: 'localhost' }));
  await assert.rejects(connect({ ca, servername: 'wrong.invalid' }));
  await connect({ ca, servername: 'localhost' });
});
