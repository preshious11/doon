const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { scanFixture } = require('../../supabase/dev/fixture-integrity');

const SHA = /^[a-f0-9]{40}$/;
const HASH = /^[a-f0-9]{64}$/;
const FUNCTIONS = ['push-challenge', 'run-pipeline'];
class ReleaseError extends Error {}
function demand(condition, code) { if (!condition) throw new ReleaseError(code); }
const hash = value => createHash('sha256').update(value).digest('hex');
function filesUnder(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).flatMap(entry => {
    demand(!entry.isSymbolicLink(), 'symlink_forbidden');
    const file = path.join(dir, entry.name);
    return entry.isDirectory() ? filesUnder(file, base) : [path.relative(base, file).replaceAll('\\', '/')];
  });
}
function migrations(root) {
  const dir = path.join(root, 'supabase/migrations');
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort();
  const seen = new Set();
  return files.map(file => {
    demand(/^\d{14}_[a-z0-9_]+\.sql$/.test(file), 'migration_name_invalid');
    const version = file.slice(0, 14);
    demand(!seen.has(version), 'migration_version_collision'); seen.add(version);
    demand(!fs.lstatSync(path.join(dir, file)).isSymbolicLink(), 'symlink_forbidden');
    const sql = fs.readFileSync(path.join(dir, file), 'utf8').replace(/\r\n/g, '\n');
    // Reuse the existing lexer to reject top-level transaction escape statements.
    try { scanFixture('-- test: migration\n' + sql); } catch { throw new ReleaseError('migration_transaction_invalid'); }
    return { version, file, sha256: hash(sql) };
  });
}
function edge(root, name) {
  demand(FUNCTIONS.includes(name), 'function_not_allowlisted');
  const dir = path.join(root, 'supabase/functions', name);
  return hash(JSON.stringify(filesUnder(dir).map(file => [file, hash(fs.readFileSync(path.join(dir, file), 'utf8').replace(/\r\n/g, '\n'))])));
}
function manifest(root, sourceSha, compatibility) {
  demand(SHA.test(sourceSha), 'immutable_sha_required');
  validateCompatibility(compatibility);
  return { format: 1, sourceSha, migrations: migrations(root), functions: FUNCTIONS.map(name => ({ name, sha256: edge(root, name) })), compatibility,
    requirements: { validation: 'validate.yml', staging: 'deploy-staging.yml', productionReview: true, recoveryReview: true } };
}
function validateCompatibility(c) {
  demand(c && typeof c.applicationVersion === 'string' && /^\d+\.\d+\.\d+$/.test(c.applicationVersion), 'application_version_required');
  demand(c.runtime === 'native-build' && c.ota === false, 'unsupported_runtime');
  demand(Array.isArray(c.rollout) && c.rollout.length > 0 && c.rollout.every(s => ['drain-workers', 'upgrade-clients', 'refresh-schema', 'provision-roles', 'redact-history'].includes(s)), 'rollout_required');
  demand(c.rollout.includes('drain-workers') && c.rollout.includes('refresh-schema'), 'rollout_incomplete');
  demand(typeof c.review === 'string' && /^[A-Za-z0-9._/-]{1,100}$/.test(c.review), 'compatibility_review_required');
}
function verifyManifest(root, m, sha) {
  demand(m?.sourceSha === sha && SHA.test(sha), 'source_sha_mismatch');
  demand(JSON.stringify(m) === JSON.stringify(manifest(root, sha, m.compatibility)), 'manifest_drift');
  return hash(JSON.stringify(m));
}
function pending(plan, history) {
  demand(Array.isArray(history) && history.length <= plan.length, 'migration_history_invalid');
  history.forEach((row, i) => demand(row.version === plan[i].version && row.sha256 === plan[i].sha256, 'migration_history_drift'));
  return plan.slice(history.length);
}
function approval(a, environment, digest, sha) {
  demand(a?.enabled === true, 'deployment_disabled');
  demand(['staging', 'production'].includes(environment) && a.environment === environment, 'environment_mismatch');
  demand(a.sourceSha === sha && a.manifestSha256 === digest && HASH.test(digest), 'release_not_approved');
  demand(typeof a.expiresAt === 'string' && Date.parse(a.expiresAt) > Date.now(), 'approval_expired');
  demand(/^[a-z]{20}$/.test(a.projectRef) && /^[a-z]{20}$/.test(a.productionProjectRef), 'project_identity_required');
  demand(typeof a.clusterIdentity === 'string' && /^[a-f0-9-]{36}$/.test(a.clusterIdentity), 'cluster_identity_required');
  demand(typeof a.productionClusterIdentity === 'string' && /^[a-f0-9-]{36}$/.test(a.productionClusterIdentity), 'production_identity_required');
  demand(a.environment === 'production' ? a.projectRef === a.productionProjectRef && a.clusterIdentity === a.productionClusterIdentity
    : a.projectRef !== a.productionProjectRef && a.projectRef !== 'etiqisoxcvfiokptdfyd' && a.clusterIdentity !== a.productionClusterIdentity, 'staging_production_overlap');
  demand(a.isolationReview === true && a.authReview === true && a.syntheticAccountsOnly === true && a.egressContained === true && a.schedulerContained === true, 'isolation_not_verified');
  demand(a.recoveryVerified === true && a.compatibilityReviewed === true && typeof a.recoveryEvidence === 'string' && HASH.test(a.recoveryEvidence), 'recovery_not_verified');
  demand(a.applicationId === (environment === 'staging' ? 'com.preshious11.doon.staging' : 'com.preshious11.doon'), 'application_identity_mismatch');
  demand(a.externalDestinations?.length === 0, 'external_destinations_not_supported');
  demand(a.gatewayJwtVerification === true, 'gateway_verification_required');
  if (environment === 'production') demand(a.acceptance?.status === 'passed' && HASH.test(a.acceptance.evidenceSha256 || '')
    && ['extensions','realtime','deviceFlows','schemaCache','recovery'].every(k => a.acceptance[k] === 'passed'), 'production_acceptance_incomplete');
  return a;
}
function safeFailure(error) { return error instanceof ReleaseError ? error.message : 'release_failed'; }
module.exports = { SHA, HASH, FUNCTIONS, ReleaseError, demand, hash, filesUnder, migrations, edge, manifest, verifyManifest, pending, approval, safeFailure };
