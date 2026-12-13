const { createPublicKey, verify } = require('node:crypto');
const { Buffer } = require('node:buffer');
const { demand, HASH, hash } = require('./contract.cjs');
const REQUIRED_JOBS = Object.freeze(['edge', 'offline', 'postgres']);
async function request(env, route, method = 'GET', body, fetcher = fetch) {
  demand(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(env.GITHUB_REPOSITORY || '') && env.GH_TOKEN, 'github_configuration_required');
  const response = await fetcher('https://api.github.com/repos/' + env.GITHUB_REPOSITORY + route, {
    method, redirect: 'error', signal: AbortSignal.timeout(30000),
    headers: { Authorization: 'Bearer ' + env.GH_TOKEN, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  demand(response.ok, 'github_evidence_unavailable');
  return response.status === 204 ? null : response.json();
}
const repositoryMatches = (env, run) => ['repository', 'head_repository'].every(key =>
  String(run[key]?.id) === env.GITHUB_REPOSITORY_ID && run[key]?.full_name === env.GITHUB_REPOSITORY);
async function successfulRun(env, workflow, sha, revision, api = request) {
  const path = '.github/workflows/' + workflow;
  demand(HASH.test(revision || '') && /^[1-9][0-9]*$/.test(env.GITHUB_REPOSITORY_ID || ''), 'workflow_approval_required');
  const file = await api(env, '/contents/' + path + '?ref=' + sha);
  demand(file.path === path && file.encoding === 'base64' && typeof file.content === 'string'
    && hash(Buffer.from(file.content, 'base64')) === revision, 'workflow_revision_mismatch');
  const metadata = await api(env, '/actions/workflows/' + workflow);
  demand(Number.isSafeInteger(metadata.id) && metadata.path === path, 'workflow_identity_mismatch');
  const data = await api(env, '/actions/workflows/' + workflow + '/runs?head_sha=' + sha + '&branch=main&per_page=100');
  const run = data.workflow_runs?.[0];
  demand(run && run.head_sha === sha && run.head_branch === 'main' && run.status === 'completed' && run.conclusion === 'success'
    && repositoryMatches(env, run) && run.workflow_id === metadata.id && run.path === path
    && run.event === (workflow === 'validate.yml' ? 'push' : 'workflow_dispatch')
    && Number.isSafeInteger(run.id) && Number.isSafeInteger(run.run_attempt) && run.run_attempt > 0, 'required_run_missing');
  const jobs = await api(env, '/actions/runs/' + run.id + '/attempts/' + run.run_attempt + '/jobs?per_page=100');
  const expected = workflow === 'validate.yml' ? REQUIRED_JOBS : ['release'];
  demand(jobs.total_count === expected.length && jobs.jobs.length === expected.length
    && JSON.stringify(jobs.jobs.map(j => j.name).sort()) === JSON.stringify(expected)
    && jobs.jobs.every(j => j.run_id === run.id && j.head_sha === sha && j.status === 'completed'
      && j.conclusion === 'success' && (j.run_attempt === undefined || j.run_attempt === run.run_attempt)), 'required_jobs_incomplete');
  return run;
}
function verifyStagingAttestation(envelope, policy, expected, now = Date.now()) {
  demand(typeof envelope?.payload === 'string' && typeof envelope.signature === 'string'
    && typeof policy?.publicKey === 'string' && HASH.test(policy.keySha256 || ''), 'staging_attestation_required');
  const key = createPublicKey(policy.publicKey);
  demand(key.asymmetricKeyType === 'ed25519'
    && hash(key.export({ type: 'spki', format: 'der' })) === policy.keySha256, 'staging_trust_anchor_mismatch');
  const bytes = Buffer.from(envelope.payload, 'base64url');
  demand(verify(null, bytes, key, Buffer.from(envelope.signature, 'base64url')), 'staging_signature_invalid');
  const claims = JSON.parse(bytes.toString('utf8'));
  demand(Object.entries(expected).every(([name, value]) => claims[name] === value), 'staging_claim_mismatch');
  demand(Number.isSafeInteger(claims.issuedAt) && Number.isSafeInteger(claims.expiresAt)
    && claims.issuedAt <= now && now < claims.expiresAt && claims.expiresAt - claims.issuedAt <= 3600000, 'staging_attestation_expired');
}
async function verifyGate(env, target, sha, digest, approved, api = request) {
  demand(env.GITHUB_EVENT_NAME === 'workflow_dispatch' && env.GITHUB_REF === 'refs/heads/main', 'trusted_main_dispatch_required');
  demand(/^[1-9][0-9]*$/.test(env.GITHUB_RUN_ID || ''), 'run_identity_required');
  const currentRun = await api(env, '/actions/runs/' + env.GITHUB_RUN_ID);
  demand(currentRun.event === 'workflow_dispatch' && currentRun.head_branch === 'main' && currentRun.status === 'in_progress'
    && currentRun.head_sha === env.GITHUB_SHA && currentRun.path === '.github/workflows/deploy-' + target + '.yml'
    && repositoryMatches(env, currentRun) && currentRun.id === Number(env.GITHUB_RUN_ID)
    && currentRun.run_attempt === Number(env.GITHUB_RUN_ATTEMPT), 'deployment_run_mismatch');
  const reviews = await api(env, '/actions/runs/' + env.GITHUB_RUN_ID + '/approvals');
  demand(Array.isArray(reviews) && reviews.some(r => r.state === 'approved' && r.environments?.some(e => e.name === target)), 'deployment_approval_missing');
  const branch = await api(env, '/branches/main');
  demand(branch.protected === true, 'main_protection_required');
  const comparison = await api(env, '/compare/' + sha + '...main');
  demand(['ahead', 'identical'].includes(comparison.status) && comparison.merge_base_commit?.sha === sha, 'release_not_on_main');
  const environment = await api(env, '/environments/' + target);
  const reviewers = environment.protection_rules?.find(r => r.type === 'required_reviewers');
  demand(reviewers?.reviewers?.length > 0 && reviewers.prevent_self_review === true && environment.can_admins_bypass === false, 'protected_environment_required');
  demand(environment.deployment_branch_policy?.custom_branch_policies === true, 'environment_branch_policy_required');
  const policies = await api(env, '/environments/' + target + '/deployment-branch-policies');
  demand(policies.total_count === 1 && policies.branch_policies?.[0]?.name === 'main' && policies.branch_policies[0].type === 'branch', 'main_only_environment_required');
  const validation = await successfulRun(env, 'validate.yml', sha, approved.validationWorkflowSha256, api);
  let stagingRun = null;
  if (target === 'staging') demand(env.GITHUB_SHA === sha, 'staging_dispatch_sha_mismatch');
  else {
    const policy = approved.stagingSigner;
    const staging = await successfulRun(env, 'deploy-staging.yml', sha, policy?.workflowSha256, api);
    demand(/^[a-z]{20}$/.test(policy.projectRef || '') && policy.projectRef !== approved.projectRef
      && typeof policy.clusterIdentity === 'string' && policy.clusterIdentity !== approved.clusterIdentity, 'staging_identity_missing');
    verifyStagingAttestation(approved.stagingAttestation, policy, {
      format: 1, repository: env.GITHUB_REPOSITORY, repositoryId: env.GITHUB_REPOSITORY_ID,
      workflowId: staging.workflow_id, workflowSha256: policy.workflowSha256, runId: staging.id,
      runAttempt: staging.run_attempt, sourceSha: sha, manifestSha256: digest, environment: 'staging',
      projectRef: policy.projectRef, clusterIdentity: policy.clusterIdentity, outcome: 'passed',
      productionRunId: currentRun.id, productionRunAttempt: currentRun.run_attempt,
    });
    stagingRun = staging.id;
  }
  return { validationRun: validation.id, validationAttempt: validation.run_attempt, stagingRun, approvalRun: Number(env.GITHUB_RUN_ID) };
}
module.exports = { request, successfulRun, verifyGate, verifyStagingAttestation };
