#!/usr/bin/env node
// PostgREST schema-cache contract check.
// Probes every rpc() and table the app calls and verifies each is present in
// the PostgREST schema cache. Use this after every migration deploy and in CI.
//
// Exit 0 = all present. Exit 1 = one or more missing.
// Output: JSON lines on stdout.
//
// Usage:
//   node scripts/release/check-openapi-contract.cjs
//   SUPABASE_URL=... SUPABASE_ANON_KEY=... node scripts/release/check-openapi-contract.cjs

'use strict';
const fs = require('node:fs');
const https = require('node:https');
const path = require('node:path');

// --- Configuration -----------------------------------------------------------

// RPCs: [name, probe_body, description]
// probe_body must trigger a non-PGRST202 response when the function is present
// (even a 401 or 400 is fine — it proves the function is in the schema cache).
const RPCS = [
  // No-param functions — probe with null body
  ['app_status',          null,         'pre-sign-in gate'],
  ['current_legal',       null,         'sign-in screen legal docs'],
  ['market_data_state',   null,         'DataGate catalogue call'],
  // Parameterised — probe with minimal valid params that return non-404
  ['terms_status',        null,         'TermsGate boot check'],
  ['accept_terms',        '{"p_version":"__probe__"}', 'terms acceptance'],
  ['account_preferences', '{"p_patch":null,"p_expected":null}', 'profile preferences'],
  ['export_my_data',      null,         'data export / recovery screen'],
  ['report_app_error',    '{"p_message":"__probe__"}', 'client error reporting'],
  ['delete_my_account',   null,         'account deletion'],
  ['quiet_market_summary',null,         'quiet-market component'],
  ['new_push_installation',null,        'push setup'],
  ['push_binding_ack',
    '{"p_installation":"00000000-0000-0000-0000-000000000000",' +
    '"p_capability":"__probe__",' +
    '"p_expected":"00000000-0000-0000-0000-000000000000",' +
    '"p_action":"__probe__"}',          'push ack'],
  ['revoke_push_binding',
    '{"p_installation":"00000000-0000-0000-0000-000000000000",' +
    '"p_capability":"__probe__",' +
    '"p_expected":"00000000-0000-0000-0000-000000000000"}', 'push revoke'],
  ['begin_push_enrollment',
    '{"p_installation":"00000000-0000-0000-0000-000000000000",' +
    '"p_capability":"__probe__",' +
    '"p_expected":"00000000-0000-0000-0000-000000000000",' +
    '"p_token":"__probe__","p_platform":"ios"}', 'push enrollment begin'],
  ['complete_push_enrollment',
    '{"p_installation":"00000000-0000-0000-0000-000000000000",' +
    '"p_capability":"__probe__",' +
    '"p_expected":"00000000-0000-0000-0000-000000000000",' +
    '"p_id":"00000000-0000-0000-0000-000000000000",' +
    '"p_token":"__probe__","p_proof":"__probe__"}', 'push enrollment complete'],
];

// Tables/views — a 404 means missing from schema cache; anything else means present.
const TABLES = [
  'app_copy', 'app_flags', 'assets', 'data_sources', 'experience_levels',
  'journal_entries', 'journal_summary', 'journal_view', 'latest_prices', 'lessons',
  'live_record', 'market_alerts', 'market_context', 'news_articles', 'platforms',
  'results_equity_curve', 'results_method', 'results_strict', 'results_summary',
  'rule_lessons_current', 'signal_events', 'signal_history', 'signal_marks',
  'signal_stats', 'signals',
];

// --- Env / .env.local loading ------------------------------------------------

function loadEnv() {
  let url = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL;
  let key = process.env.SUPABASE_ANON_KEY || process.env.EXPO_PUBLIC_SUPABASE_KEY;
  if (!url || !key) {
    const candidates = [
      path.resolve(__dirname, '../../.env.local'),
      path.resolve(process.cwd(), '.env.local'),
    ];
    for (const envPath of candidates) {
      if (!fs.existsSync(envPath)) continue;
      for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
        const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.+)$/);
        if (!m) continue;
        if (m[1] === 'EXPO_PUBLIC_SUPABASE_URL' && !url) url = m[2].trim();
        if (m[1] === 'EXPO_PUBLIC_SUPABASE_KEY' && !key) key = m[2].trim();
      }
      if (url && key) break;
    }
  }
  if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_ANON_KEY are required (set in .env.local or environment)');
  return { url: url.replace(/\/$/, ''), key };
}

// --- HTTP probe --------------------------------------------------------------

function probe(urlStr, method, body, key) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const opts = {
      hostname: u.hostname, port: 443, path: u.pathname + u.search,
      method, headers: {
        'apikey': key,
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
    };
    const req = https.request(opts, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(data); } catch {}
        resolve({ status: res.statusCode, json });
      });
    });
    req.on('error', reject);
    req.setTimeout(10000, () => { req.destroy(); reject(new Error('timeout')); });
    if (body) req.write(body);
    req.end();
  });
}

function isMissing({ status, json }) {
  return status === 404 && json?.code === 'PGRST202';
}

// --- Main --------------------------------------------------------------------

async function main() {
  const { url, key } = loadEnv();
  const base = `${url}/rest/v1`;
  const missing = [];
  const present = [];

  // Check RPCs
  for (const [name, body] of RPCS) {
    const result = await probe(`${base}/rpc/${name}`, 'POST', body ?? '{}', key);
    const entry = { type: 'rpc', name };
    if (isMissing(result)) {
      missing.push(entry);
      console.log(JSON.stringify({ ...entry, status: 'missing' }));
    } else {
      present.push(entry);
      console.log(JSON.stringify({ ...entry, status: 'present', http: result.status }));
    }
  }

  // Check tables
  for (const name of TABLES) {
    const result = await probe(`${base}/${name}?limit=0`, 'GET', null, key);
    const entry = { type: 'table', name };
    if (result.status === 404) {
      missing.push(entry);
      console.log(JSON.stringify({ ...entry, status: 'missing' }));
    } else {
      present.push(entry);
      console.log(JSON.stringify({ ...entry, status: 'present', http: result.status }));
    }
  }

  const passed = missing.length === 0;
  console.log(JSON.stringify({
    check: 'openapi-contract',
    status: passed ? 'passed' : 'failed',
    present: present.length,
    missing: missing.length,
    missing_items: missing.map(e => `${e.type}/${e.name}`),
  }));
  process.exitCode = passed ? 0 : 1;
}

main().catch(e => {
  console.error(JSON.stringify({ check: 'openapi-contract', status: 'error', message: e.message }));
  process.exitCode = 1;
});
