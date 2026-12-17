const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const crypto = require('node:crypto');
const { load } = require('./helpers.cjs');

const proof = 'a'.repeat(64);
const endpoint = 'ExpoPushToken[synthetic]';
function device() {
  let stored, user = scope('A'), offline = false;
  const calls = [];
  function scope(userId) { return { userId, signal: new AbortController().signal }; }
  const api = load('src/lib/push-binding.ts', {
    'react-native': { Platform: { OS: 'ios' } },
    'expo-secure-store': {
      WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'device',
      getItemAsync: async () => stored,
      setItemAsync: async (_, value, options) => { assert.equal(options.keychainAccessible,'device'); stored = value; },
    },
    '@/state/account-scope': { currentAccount: () => user, isCurrent: account => account === user },
    '@/lib/supabase': { supabase: {
      rpc: (name,args) => ({ abortSignal: async () => {
        calls.push([name,args]);
        if (offline) return { error: true };
        const result = { new_push_installation: { installation:'device', capability:'synthetic', generation:'initial' },
          push_binding_ack:null, begin_push_enrollment:'request', complete_push_enrollment:'verified', revoke_push_binding:'released' };
        return { data: result[name] };
      }}),
      functions: { invoke: async () => ({ error: true }) },
    }},
  });
  return { api, calls, user: () => user, switch: id => { user=scope(id); }, offline: value => { offline=value; },
    state: () => JSON.parse(stored), setRaw: value => { stored = value; },
    setRenewed: time => { stored=JSON.stringify({ ...JSON.parse(stored), renewed:time }); } };
}
const flush = () => new Promise(resolve => setImmediate(resolve));
test('malformed persisted installation is replaced without submitting its capability', async () => {
  for (const raw of ['{', '{"installation":"unknown","owner":[]}', '{"installation":"wrong","capability":"bad","generation":"wrong","owner":"A","pending":[] }']) {
    const d = device();
    d.setRaw(raw);
    assert.equal(await d.api.enrollPushEndpoint(d.user(), endpoint), false);
    assert.equal(d.calls[0][0], 'new_push_installation');
    assert.equal(d.state().installation, 'device');
  }
});
test('a backwards device clock cannot extend verification or supply a server expiry', async () => {
  const d=device();
  await d.api.enrollPushEndpoint(d.user(),endpoint);
  d.api.receivePushProof({type:'doon.push.verify',id:'request',proof});
  await flush();
  d.setRenewed(Date.now()+86400000);
  assert.equal(await d.api.enrollPushEndpoint(d.user(),endpoint),false);
  const [name,args]=d.calls.at(-1);
  assert.equal(name,'begin_push_enrollment');
  assert.deepEqual(Object.keys(args).sort(),['p_capability','p_expected','p_installation','p_platform','p_token']);
});
test('silent loss stays pending and unsolicited messages and previous-account challenges are ignored', async () => {
  const d=device();
  assert.equal(await d.api.enrollPushEndpoint(d.user(),endpoint),false);
  assert.equal(await d.api.enrollPushEndpoint(d.user(),endpoint),false);
  assert.equal(d.calls.filter(([n])=>n==='begin_push_enrollment').length,1);
  d.api.receivePushProof({type:'doon.push.verify', id:'foreign',proof});
  await flush();
  d.switch('B');
  d.api.receivePushProof({type:'doon.push.verify', id:'request',proof});
  await flush();
  assert.equal(d.calls.some(([n])=>n==='complete_push_enrollment'),false);
  assert.equal(d.state().pending.id,'request');
});
test('only a matching challenge completes; offline release persists and reconnect uses the acknowledged generation', async () => {
  const d=device();
  await d.api.enrollPushEndpoint(d.user(),endpoint);
  d.api.receivePushProof({type:'doon.push.verify', id:'request',proof});
  await flush();
  assert.equal(d.state().generation,'verified');
  assert.equal(JSON.stringify(d.state()).includes(proof),false);
  assert.equal(await d.api.enrollPushEndpoint(d.user(),endpoint),true);
  d.offline(true);
  await assert.rejects(d.api.relinquishPushBinding(d.user(),d.user().signal));
  assert.equal(d.state().release,true);
  d.offline(false); d.switch(null);
  d.api.retryPushRelease(d.user()); await flush();
  assert.equal(d.state().owner,'');
  assert.equal(d.calls.at(-1)[1].p_expected,'verified');
});
test('edge dispatch sends a random proof only to the reserved endpoint and stores only its digest',async () => {
  let handler, reserved, sent, allow=true, ticket={status:'ok',id:'synthetic-ticket'};
  const source=fs.readFileSync('supabase/functions/push-challenge/index.ts','utf8');
  const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  vm.runInNewContext(code,{exports:{},require:id=>id.includes('server.ts')?{serve:fn=>{handler=fn;}}:{createClient:()=>({
    auth:{getUser:async()=>({data:{user:{id:'caller'}}})},
    rpc:async(name,args)=>{assert.equal(name,'reserve_push_challenge');reserved=args;return {data:allow};}
  })}, Deno:{env:{get:key=>key.startsWith('SUPABASE_')?'synthetic':undefined}},crypto:crypto.webcrypto,TextEncoder,Response,AbortSignal,
  fetch:async(url,opts)=>{assert.equal(url,'https://exp.host/--/api/v2/push/send'); sent=JSON.parse(opts.body);return Response.json({data:ticket});}});
  const call=(body=JSON.stringify({id:'00000000-0000-4000-8000-000000000112',token:endpoint}))=>
    handler(new Request('https://mock.invalid',{method:'POST',headers:{Authorization:'Bearer synthetic'},body}));
  for (const malformed of ['{','null','{"id":"bad","token":"bad"}']) assert.equal((await call(malformed)).status,400);
  assert.equal(reserved,undefined);
  const answer=await call();
  assert.equal(answer.status,202);assert.equal(await answer.text(),'');assert.equal(sent.to,endpoint);
  assert.equal(reserved.p_owner,'caller');assert.equal(reserved.p_digest,crypto.createHash('sha256').update(sent.data.proof).digest('hex'));
  assert.equal(JSON.stringify(reserved).includes(sent.data.proof),false);
  ticket={status:'error',details:{error:'DeviceNotRegistered'}};
  assert.equal((await call()).status,503);
  allow=false; sent=null; assert.equal((await call()).status,409); assert.equal(sent,null);
});
