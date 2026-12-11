const test=require('node:test');
const assert=require('node:assert/strict');
const {load}=require('./helpers.cjs');
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function setup() {
 const scope=load('src/state/account-scope.ts');
 const mod=load('src/data/user-sync.ts',{'@/state/account-scope':scope,'@/lib/supabase':{supabase:{}}});
 const account=scope.switchAccount('A'), seen=[];
 let state={revision:0,experience:'starting',markets:[],platforms:[],watchlist:[],displayName:'',
 notifications:{signals:true,updates:true,alerts:true,news:false},onboardingDone:false};
 let calls=0;
 const transport=async (s,patch,expected)=>{
  calls++;
  if(patch && expected!==state.revision)return {status:'conflict',snapshot:structuredClone(state)};
  if(patch)state={...state,...patch,notifications:{...state.notifications,...patch.notifications},revision:state.revision+1,onboardingDone:!!patch.completeOnboarding||state.onboardingDone};
  return {status:'success',snapshot:structuredClone(state)};
 };
 return {scope,mod,account,seen,transport,get state(){return state},get calls(){return calls}};
}
test('queued notification patches preserve unrelated fields and ordered local edits',async()=>{
 const x=setup(),session=x.mod.preferenceSession(x.account,s=>x.seen.push(s),x.transport);
 await session.refresh();
 await Promise.all([session.mutate({notifications:{news:true}}),session.mutate({notifications:{alerts:false}})]);
 assert.equal(x.state.notifications.news,true);assert.equal(x.state.notifications.alerts,false);assert.equal(x.state.revision,2);
});
test('two devices conflict and an older retry cannot revert a newer save',async()=>{
 const x=setup(),a=x.mod.preferenceSession(x.account,()=>{},x.transport),b=x.mod.preferenceSession(x.account,()=>{},x.transport);
 await a.refresh();await b.refresh();
 await a.mutate({notifications:{news:true}});
 assert.equal((await b.mutate({notifications:{alerts:false}})).status,'conflict');
 assert.equal((await b.mutate({notifications:{alerts:false}})).status,'success');
 assert.equal((await a.mutate({notifications:{news:false}},false,0)).status,'conflict');
 assert.equal(x.state.notifications.news,true);assert.equal(x.state.notifications.alerts,false);
});
test('delayed hydration cannot replace a committed local edit',async()=>{
 const x=setup(),pending=deferred();let delay=false;
 const session=x.mod.preferenceSession(x.account,s=>x.seen.push(s),(...args)=>delay&&!args[1]?pending.promise:x.transport(...args));
 await session.refresh();delay=true;const refresh=session.refresh();
 await session.mutate({markets:['crypto']});pending.resolve({status:'success',snapshot:{...x.state,revision:0,markets:[]}});
 await refresh;assert.deepEqual(x.seen.at(-1).markets,['crypto']);
});

test('superseded hydration failure cannot turn a newer successful refresh into a load failure',async()=>{
 const x=setup(),pending=deferred();let delay=true;
 const session=x.mod.preferenceSession(x.account,s=>x.seen.push(s),(...args)=>delay?pending.promise:x.transport(...args));
 const old=session.refresh();delay=false;await session.refresh();pending.reject(Error('synthetic private diagnostic'));
 await old;assert.equal(x.seen.length,1);
});
test('old callbacks and pending replies cannot cross account generations',async()=>{
 const x=setup(),pending=deferred();let delay=false;
 const session=x.mod.preferenceSession(x.account,s=>x.seen.push(s),(...args)=>delay?pending.promise:x.transport(...args));
 await session.refresh();delay=true;const save=session.mutate({displayName:'private A'});await tick();
 x.scope.switchAccount('B');pending.resolve({status:'success',snapshot:{...x.state,displayName:'private A',revision:1}});
 assert.equal((await save).status,'obsolete');assert.equal(x.seen.length,1);
 x.scope.switchAccount(null);x.scope.switchAccount('A');
 assert.equal((await session.mutate({displayName:'old callback'})).status,'obsolete');
});
test('lost response rereads without retry and blocks onboarding completion',async()=>{
 const x=setup();let mutations=0;
 const session=x.mod.preferenceSession(x.account,s=>x.seen.push(s),async(...args)=>{
  const reply=await x.transport(...args);if(args[1]){mutations++;throw Error('synthetic secret')}return reply;
 });
 await session.refresh();
 assert.equal((await session.mutate({markets:['crypto']})).status,'failed');
 assert.deepEqual(x.seen.at(-1).markets,['crypto']);
 assert.equal((await session.mutate({completeOnboarding:true},true)).status,'failed');
 assert.equal(mutations,1);assert.equal(x.state.onboardingDone,false);
});
test('onboarding waits for queued preferences and sends final snapshot atomically',async()=>{
 const x=setup(),session=x.mod.preferenceSession(x.account,()=>{},x.transport);await session.refresh();
 const first=session.mutate({markets:['crypto'],watchlist:['BTC/USDT']});
 const finish=session.mutate(s=>({markets:s.markets,watchlist:s.watchlist,notifications:s.notifications,completeOnboarding:true}),true);
 await first;assert.equal((await finish).status,'success');assert.equal(x.state.onboardingDone,true);assert.deepEqual(x.state.markets,['crypto']);
});
test('foreground or reconnect refresh publishes canonical remote preferences',async()=>{
 const x=setup(),session=x.mod.preferenceSession(x.account,s=>x.seen.push(s),x.transport);await session.refresh();
 await x.transport(x.account,{markets:['forex']},0);await session.refresh();
 assert.deepEqual(x.seen.at(-1).markets,['forex']);
});

test('a failed queued mutation prevents the queued onboarding completion',async()=>{
 const x=setup();let writes=0;
 const session=x.mod.preferenceSession(x.account,()=>{},async(...args)=>{
  if(args[1]){writes++;return {status:'failed'}}return x.transport(...args);
 });
 await session.refresh();
 const results=await Promise.all([session.mutate({markets:['crypto']}),session.mutate({completeOnboarding:true},true)]);
 assert.equal(results[0].status,'failed');assert.equal(results[1].status,'failed');assert.equal(writes,1);
 assert.equal(x.state.onboardingDone,false);
});

test('RPC pins the originating credential and sanitizes transport errors',async()=>{
 const scope=load('src/state/account-scope.ts'),account=scope.switchAccount('A');
 const pending=deferred();let header,signal,args;
 const client={auth:{getSession:async()=>({data:{session:{user:{id:'A'},access_token:'synthetic-A-token'}}})},
  rpc:(...a)=>{args=a;return {setHeader:(name,value)=>{header=[name,value];return {abortSignal:s=>{signal=s;return pending.promise}}}}}};
 const mod=load('src/data/user-sync.ts',{'@/state/account-scope':scope,'@/lib/supabase':{supabase:client}});
 const save=mod.requestPreferences(account,{markets:['stocks']},2);await tick();
 assert.deepEqual(header,['Authorization','Bearer synthetic-A-token']);assert.equal(signal,account.signal);
 assert.equal(args[0],'account_preferences');assert.equal(args[1].p_patch.markets[0],'stock');
 scope.switchAccount('B');pending.resolve({data:{status:'success'}});
 assert.equal((await save).status,'obsolete');
 const b=scope.currentAccount();client.auth.getSession=async()=>({data:{session:{user:{id:'B'},access_token:'synthetic-B'}}});
 client.rpc=()=>({setHeader:()=>({abortSignal:async()=>({error:{message:'synthetic private response'}})})});
 await assert.rejects(mod.requestPreferences(b),e=>e.message==='preferences_unavailable');
});
