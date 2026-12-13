const fs = require('node:fs');
const path = require('node:path');
const { demand, hash, HASH } = require('./contract.cjs');

const legacyProject = 'etiqisoxcvfiokptdfyd';
const pipelineCommand = /^\s*select\s+(?:public\.)?invoke_run_pipeline\(\)\s*;?\s*$/i;
const productionBound = (text, approval) => approval.environment === 'staging'
  && [legacyProject, approval.productionProjectRef].some(ref => text.toLowerCase().includes(ref));

function schedulerPlan(root, approval, pending) {
  const policy = approval.scheduler;
  demand(approval.schedulerContained === true && approval.egressContained === true
    && HASH.test(policy?.containmentEvidenceSha256 || ''), 'scheduler_containment_unverified');
  const expected = 'https://' + approval.projectRef + '.supabase.co/functions/v1/run-pipeline';
  demand(policy.endpoint === expected && HASH.test(policy.invokerSha256 || '') && HASH.test(policy.jobsSha256 || ''), 'scheduler_policy_invalid');
  // The independent review binds each pending SQL file and the expected state after it.
  // Never bootstrap staging using historical migrations that temporarily install production routes.
  demand(Array.isArray(policy.pending) && policy.pending.length === pending.length, 'scheduler_plan_unreviewed');
  return pending.map((item, i) => {
    const sql = fs.readFileSync(path.join(root, 'supabase/migrations', item.file), 'utf8').replace(/\r\n/g, '\n');
    demand(!productionBound(sql, approval), 'candidate_scheduler_production_destination');
    const step = policy.pending[i];
    demand(step.version === item.version && step.sha256 === item.sha256 && hash(sql) === item.sha256
      && HASH.test(step.invokerSha256 || '') && HASH.test(step.jobsSha256 || ''), 'scheduler_plan_unreviewed');
    return { ...step, endpoint: expected };
  });
}

async function verifyScheduler(client, approval, expected) {
  const { rows: [invoker] } = await client.query(`select pg_catalog.pg_get_functiondef(
    pg_catalog.to_regprocedure('public.invoke_run_pipeline()')) as definition`);
  const { rows: jobs } = await client.query(`select jobname, schedule, command, database, username, active
    from cron.job order by jobname, jobid`);
  const definition = invoker?.definition;
  demand(typeof definition === 'string', 'scheduler_invoker_missing');
  demand(!productionBound(definition, approval) && !jobs.some(job => productionBound(job.command, approval)), 'scheduler_production_destination');
  demand(hash(definition.replace(/\r\n/g, '\n')) === expected.invokerSha256
    && hash(JSON.stringify(jobs)) === expected.jobsSha256, 'scheduler_definition_drift');
  const paths = jobs.filter(job => /invoke_run_pipeline|run-pipeline/i.test(job.command) || job.jobname === 'run-pipeline-edge');
  demand(paths.length === 1 && paths[0].jobname === 'run-pipeline-edge' && pipelineCommand.test(paths[0].command)
    && paths[0].database === approval.database.name, 'scheduler_path_unverified');
  // The reviewed definition must use DOON-105's configured endpoint. The full definition
  // hash, rather than this marker alone, is the independently approved execution contract.
  demand(/\boperator_settings\b/i.test(definition) && /'pipeline_endpoint'/.test(definition), 'scheduler_requires_configured_invoker');
  const { rows } = await client.query("select value from public.operator_settings where key='pipeline_endpoint'");
  demand(rows.length === 1 && rows[0].value === expected.endpoint, 'scheduler_endpoint_mismatch');
}

module.exports = { schedulerPlan, verifyScheduler };
