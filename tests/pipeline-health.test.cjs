const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { load } = require('./helpers.cjs');
const { monitorConfig } = require('../supabase/dev/operator-connection');
const root = 'supabase/functions/run-pipeline/';
const environment = values => ({ env: { get: key => values[key] } });

for (const [outcome, expected] of [
  ['timeout', 'failed'], ['429', 'rate_limited'], ['malformed', 'failed'],
  ['write_error', 'failed'], ['stored', 'stored'], ['recent_poll', 'skipped'],
  ['older_observation', 'skipped'], ['future', 'failed'],
]) {
  test('external quote counters for ' + outcome, async () => {
    const db = {
      from: () => ({ select: () => ({ eq: async () => ({ data: [
        { id: 'listed', symbol: 'AAPL', quote_symbol: 'AAPL', asset_class: 'stock' },
        { id: 'crypto', symbol: 'BTC/USD', asset_class: 'crypto' },
        { id: 'etf', symbol: 'USO', quote_symbol: 'WTI', asset_class: 'commodity', kind: 'proxy' },
      ] }) }) }),
      rpc: async (name, args) => {
        if (name === 'store_finnhub_stock_quote') {
          assert.equal(args.p_symbol, 'AAPL');
          return { data: outcome !== 'older_observation',
            error: outcome === 'write_error' ? { message: 'synthetic-private@example.invalid' } : null };
        }
        return { data: name === 'asset_needs_refresh' ? outcome !== 'recent_poll' : true };
      },
    };
    const { ingestExternalProviders } = load(root+'providers.ts', {}, {
      Deno: environment({ FINNHUB_API_KEY: 'synthetic-key' }),
      fetch: async url => {
        assert.equal(new URL(url).searchParams.get('symbol'), 'AAPL');
        if (outcome === 'timeout') throw new DOMException('CANARY','TimeoutError');
        if (outcome === 'malformed') return new Response('synthetic-private@example.invalid');
        return Response.json({ c: 12, t: Math.floor(Date.now() / 1000) + (outcome === 'future' ? 60 : -10) },
          { status: outcome === '429' ? 429 : 200 });
      },
    });
    const counts = await ingestExternalProviders(db);
    const finnhub = counts.providers.finnhub;
    assert.equal(finnhub[expected], expected === 'skipped' ? 2 : 1);
    assert.equal(finnhub.attempted, outcome === 'recent_poll' ? 0 : 1);
    assert.equal(counts.providers.freecryptoapi.attempted, 0);
    assert.equal(counts.providers.alphavantage.attempted, 0);
    assert.equal(counts.stored, outcome === 'stored' ? 1 : 0);
    assert.doesNotMatch(JSON.stringify(counts), /CANARY|synthetic/);
  });
}

test('simultaneous Edge handlers isolate diagnostics and return fixed responses', async () => {
  let handle;
  const logs = new Map();
  const stageReports = [];
  let finishState = 'partial_failure';
  const dbFor = id => ({id, rpc: async (name, args) => {
    if (name === 'pipeline_finish') stageReports.push(args.p_optional);
    return { data: name === 'pipeline_finish' ? finishState : true };
  }});
  const ids = [randomUUID(),randomUUID()];
  load(root+'index.ts', {
    'https://deno.land/std@0.168.0/http/server.ts': { serve: fn => {handle = fn;} },
    'https://esm.sh/@supabase/supabase-js@2': {createClient: (_, __, opts) => dbFor(opts.global.headers['x-doon-run'])},
    './providers.ts': {ingestExternalProviders: async () => ({stored:0,failed:0})},
    './sentiment.ts': {refreshSentiment: async () => ({status:'fresh'})},
    './ai-text.ts': {
      generateExplanations: async (db, key, log) => {
        logs.set(db.id,log);
        log.push({kind:'explanation',status:429,rate_limited:true});
        throw new Error('synthetic-private@example.invalid');
      },
      generateCloseTexts: async () => ({tried:0,ready:0,failed:0,waiting:0,limited:0}),
      flushRequestLog: async (db, log) => {assert.strictEqual(log, logs.get(db.id));},
    },
  }, {Deno:environment({SUPABASE_URL:'https://unused.invalid',SUPABASE_SERVICE_ROLE_KEY:'synthetic-secret'}),
    Response,performance,TextEncoder});
  const replies = await Promise.all(ids.map(run_id => handle(new Request('https://unused.invalid',{
    method:'POST',headers:{authorization:'Bearer synthetic-secret'},body:JSON.stringify({run_id})
  })).then(r=>r.json())));
  assert.notStrictEqual(logs.get(ids[0]),logs.get(ids[1]));
  for (const report of stageReports) assert.equal(report.ai_explanations.state,'failed');
  assert.deepEqual(replies,ids.map(run_id => ({run_id,state:'partial_failure'})));
  assert.doesNotMatch(JSON.stringify(stageReports),/synthetic/);
  const send = body => handle(new Request('https://unused.invalid', {
    method: 'POST', headers: { authorization: 'Bearer synthetic-secret' }, body,
  }));
  assert.equal((await send('{')).status, 400);
  finishState = 'unexpected-private-response';
  const invalid = await send(JSON.stringify({ run_id: randomUUID() }));
  assert.equal(invalid.status, 503);
  assert.doesNotMatch(await invalid.text(), /unexpected-private-response/);
});

test('operator TLS requires a named host, a verified chain and matching certificate', () => {
  const env = {DOON_MONITOR_HOST:'monitor.invalid',DOON_MONITOR_PORT:'5432',DOON_MONITOR_DATABASE:'test',DOON_MONITOR_PASSWORD:'synthetic'};
  for (const extra of [{PGSSLMODE:'disable'},{PGSSLMODE:'require'},{NODE_TLS_REJECT_UNAUTHORIZED:'0'},{DOON_MONITOR_HOST:'127.0.0.1'},{DOON_MONITOR_PASSWORD:''}])
    assert.throws(()=>monitorConfig({...env,...extra}));
  const cfg=monitorConfig(env);
  assert.equal(cfg.user,'doon_monitor');
  assert.equal(cfg.ssl.rejectUnauthorized,true);
  assert.ok(cfg.ssl.checkServerIdentity('ignored',{subjectaltname:'DNS:other.invalid'}));
  assert.equal(cfg.ssl.checkServerIdentity('ignored',{subjectaltname:'DNS:monitor.invalid'}),undefined);
});

test('operator TLS handshake rejects an untrusted chain and a mismatched DNS name', async t => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const tls = require('node:tls');
  const {execFileSync} = require('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'doon105-tls-'));
  const bundled = 'C:/Program Files/Git/usr/bin/openssl.exe';
  const openssl = fs.existsSync(bundled) ? bundled : 'openssl';
  const cert = path.join(dir,'cert.pem');
  const key = path.join(dir,'key.pem');
  t.after(() => { for (const file of [cert,key]) fs.rmSync(file,{force:true}); fs.rmdirSync(dir); });
  execFileSync(openssl,['req','-x509','-nodes','-newkey','rsa:2048','-days','1','-subj','/CN=monitor.invalid',
    '-addext','subjectAltName=DNS:monitor.invalid','-out',cert,'-keyout',key],{stdio:'ignore'});
  const server = tls.createServer({cert:fs.readFileSync(cert),key:fs.readFileSync(key)}, socket=>socket.end());
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const connect = (host, caFile) => new Promise((resolve,reject) => {
    const config = monitorConfig({DOON_MONITOR_HOST:host,DOON_MONITOR_PORT:String(server.address().port),
      DOON_MONITOR_DATABASE:'test',DOON_MONITOR_PASSWORD:'synthetic',DOON_MONITOR_CA_FILE:caFile});
    const socket=tls.connect({...config.ssl,host:'127.0.0.1',port:config.port});
    socket.once('error',reject);
    socket.once('secureConnect',()=>{socket.end();resolve();});
  });
  await assert.rejects(connect('monitor.invalid'),{code:'DEPTH_ZERO_SELF_SIGNED_CERT'});
  await assert.rejects(connect('other.invalid',cert),{code:'ERR_TLS_CERT_ALTNAME_INVALID'});
  await connect('monitor.invalid',cert);
});
