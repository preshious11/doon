const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {load}=require('./helpers.cjs');
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
const tick=()=>new Promise(r=>setImmediate(r));
function harness(){
 const scope=load('src/state/account-scope.ts'),account=scope.switchAccount('A');
 const mod=load('src/lib/terms-session.ts',{'@/state/account-scope':scope,'@/lib/supabase':{supabase:{}}});
 const seen=[];let value={status:'required',version:'v1'},writes=0;
 const transport=async(s,v)=>{if(v){writes++;value={status:'accepted',version:v}}return value};
 return {scope,account,mod,seen,transport,get writes(){return writes},set value(v){value=v}};
}
test('terms bootstrap is closed until server eligibility and closes on mandatory reacceptance',async()=>{
 const h=harness(),s=h.mod.termsSession(h.account,x=>h.seen.push(x),h.transport);
 assert.equal(s.authorize()(),false);await s.refresh();assert.equal(s.authorize()(),false);
 assert.equal(await s.accept('v1'),true);const grant=s.authorize();assert.equal(grant(),true);
 h.value={status:'required',version:'v2'};await s.refresh();assert.equal(grant(),false);assert.equal(s.authorize()(),false);
});
test('missing, malformed and failed status reads fail closed',async()=>{
 const h=harness();for(const value of [null,{}, {status:'accepted'}, {status:'accepted',version:''}]){
 const s=h.mod.termsSession(h.account,x=>h.seen.push(x),async()=>value);await s.refresh();assert.equal(s.authorize()(),false);assert.equal(h.seen.at(-1).status,'unavailable');}
 const s=h.mod.termsSession(h.account,x=>h.seen.push(x),async()=>{throw Error('synthetic private error')});await s.refresh();assert.equal(h.seen.at(-1).status,'unavailable');
});
test('old acceptance callbacks cannot submit after switching accounts or re-login',async()=>{
 const h=harness(),s=h.mod.termsSession(h.account,()=>{},h.transport);await s.refresh();
 h.scope.switchAccount('B');assert.equal(await s.accept('v1'),false);
 h.scope.switchAccount(null);h.scope.switchAccount('A');assert.equal(await s.accept('v1'),false);assert.equal(h.writes,0);
});
test('in-flight acceptance cannot publish into another account generation',async()=>{
 const h=harness(),d=deferred();const s=h.mod.termsSession(h.account,x=>h.seen.push(x),async(a,v)=>v?d.promise:h.transport(a));
 await s.refresh();const p=s.accept('v1');h.scope.switchAccount('B');d.resolve(null);assert.equal(await p,false);assert.equal(h.seen.length,1);
});
test('lost acceptance response reconciles once without replaying the mutation',async()=>{
 const h=harness();const s=h.mod.termsSession(h.account,x=>h.seen.push(x),async(a,v)=>{const r=await h.transport(a,v);if(v)throw Error('lost');return r});
 await s.refresh();assert.equal(await s.accept('v1'),false);assert.equal(h.writes,1);assert.equal(h.seen.at(-1).status,'accepted');
});
test('a stale read cannot replace a newer required version',async()=>{
 const h=harness(),d=deferred();let delay=true;const s=h.mod.termsSession(h.account,x=>h.seen.push(x),async()=>delay?d.promise:{status:'required',version:'v2'});
 const old=s.refresh();delay=false;await s.refresh();d.resolve({status:'accepted',version:'v1'});await old;assert.equal(h.seen.at(-1).version,'v2');assert.equal(s.authorize()(),false);
});
test('accept response for an older version cannot dismiss newer terms',async()=>{
 const h=harness(),d=deferred();const s=h.mod.termsSession(h.account,x=>h.seen.push(x),async(a,v)=>v?d.promise:h.transport(a));
 await s.refresh();const p=s.accept('v1');h.value={status:'required',version:'v2'};await s.refresh();d.resolve(null);
 assert.equal(await p,false);assert.equal(h.seen.at(-1).version,'v2');assert.equal(await s.accept('v1'),false);
});
test('foreground/reconnect reads invalidate old catalogue grants even if acceptance returns later',async()=>{
 const h=harness();h.value={status:'accepted',version:'v1'};const s=h.mod.termsSession(h.account,()=>{},h.transport);await s.refresh();const grant=s.authorize();
 h.value={status:'required',version:'v2'};await s.refresh();h.value={status:'accepted',version:'v2'};await s.refresh();
 assert.equal(grant(),false);assert.equal(s.authorize()(),true);
});
test('foreground recheck immediately suspends cached access while the status request is pending',async()=>{
 const h=harness(),d=deferred();let delay=false;h.value={status:'accepted',version:'v1'};
 const s=h.mod.termsSession(h.account,x=>h.seen.push(x),(...args)=>delay?d.promise:h.transport(...args));
 await s.refresh();const old=s.authorize();delay=true;const checking=s.recheck();
 assert.equal(old(),false);assert.equal(h.seen.at(-1).status,'checking');
 d.resolve({status:'accepted',version:'v1'});await checking;assert.equal(old(),false);assert.equal(s.authorize()(),true);
});
test('acceptance transport pins credential and scope and sanitizes service failures',async()=>{
 const scope=load('src/state/account-scope.ts'),account=scope.switchAccount('A'),d=deferred();let header,signal;
 const client={auth:{getSession:async()=>({data:{session:{user:{id:'A'},access_token:'synthetic-A'}}})},rpc:()=>({setHeader:(k,v)=>{header=[k,v];return {abortSignal:s=>{signal=s;return d.promise}}}})};
 const m=load('src/lib/terms-session.ts',{'@/state/account-scope':scope,'@/lib/supabase':{supabase:client}});
 const p=m.termsRequest(account,'v1');await tick();assert.deepEqual(header,['Authorization','Bearer synthetic-A']);assert.equal(signal.aborted,false);
 scope.switchAccount('B');assert.equal(signal.aborted,true);d.resolve({data:null});await assert.rejects(p,e=>e.message==='terms_unavailable');
});
test('catalogue refuses requests before eligibility and discards delayed results after revocation',async()=>{
 const scope=load('src/state/account-scope.ts'),account=scope.switchAccount('A'),d=deferred();let calls=0,allowed=false;
 const query=new Proxy({}, {get:(_,k)=>k==='then'?d.promise.then.bind(d.promise):()=>query});
 const mod=load('src/data/store.ts',{'@/state/account-scope':scope,'@/lib/rule-lessons':{ruleLessonRows:()=>[]},'@/lib/supabase':{supabase:{from:()=>{calls++;return query},rpc:()=>{calls++;return query}}}});
 await mod.loadCatalogue(account,()=>allowed);assert.equal(calls,0);allowed=true;const p=mod.loadCatalogue(account,()=>allowed);allowed=false;
 d.resolve({data:[{id:'synthetic-product'}],error:null});await p;assert.equal(mod.store.get().signals.length,0);
});
test('DataProvider starts no protected loading or subscriptions before terms acceptance',async()=>{
 const scope=load('src/state/account-scope.ts'),account=scope.switchAccount('A');let calls=0;
 const react={createContext:()=>({Provider:'Data'}),useCallback:f=>f,useEffect:f=>f(),useMemo:f=>f(),useState:v=>[v,()=>{}]};
 const m=load('src/state/data-context.tsx',{
 './account-scope':scope,react,'react/jsx-runtime':require('react/jsx-runtime'),'expo-notifications':{},'expo-network':{},'react-native':{},
 '@/lib/push-binding':{},'@/data/live':{stopLive(){},touch(){}},'@/lib/notifications':{},'@/lib/supabase':{supabase:{channel:()=>{calls++;throw Error('protected subscription')}}},
 '@/data/store':{store:{clear(){}},loadCatalogue:()=>{calls++;return Promise.resolve()}},
 '@/state/auth-context':{useAuth:()=>({account,ready:false})},'./terms-context':{useTerms:()=>({state:{status:'required',version:'v1'},authorize:()=>()=>false})},
 });m.DataProvider({children:null});await tick();assert.equal(calls,0);
});
test('legal loader rejects a partial or mixed-version document pair',async()=>{
 let data=[{kind:'terms',version:'v1'}];const m=load('src/lib/legal.ts',{react:{},'@/data/legal':{},'@/lib/supabase':{supabase:{rpc:async()=>({data})}}});
 assert.equal(await m.loadCurrentLegal(),null);data=[{kind:'terms',version:'v1'},{kind:'privacy',version:'v2'}];assert.equal(await m.loadCurrentLegal(),null);
 const document = {version:'v1', title:'Document', updated_label:'today', sections:[{heading:'Heading',body:'Body'}]};
 data = [{...document,kind:'terms'}, {...document,kind:'privacy',sections:[null]}]; assert.equal(await m.loadCurrentLegal(),null);
 data[1] = {...document,kind:'privacy'}; assert.equal((await m.loadCurrentLegal()).version,'v1');
});
test('boot order and recovery routes do not require protected catalogue success',()=>{
 const layout=fs.readFileSync('src/app/_layout.tsx','utf8'),gate=fs.readFileSync('src/components/terms-gate.tsx','utf8');
 assert.ok(layout.indexOf('<TermsProvider>')<layout.indexOf('<DataProvider>'));assert.ok(layout.includes('<LegalGate><DataGate>'));
 for(const route of ['terms','privacy','reset-password','auth/callback'])assert.ok(layout.includes("'"+route+"'"));
 for(const action of ['signOut','deleteAccount',"rpc('export_my_data')"])assert.ok(gate.includes(action));
 assert.ok(gate.includes("router.push('/notifications-sheet')"));
 const provider=fs.readFileSync('src/state/terms-context.tsx','utf8');
 assert.ok(provider.includes('owned.owner === account'));
 assert.ok(!provider.includes('key={account.generation}'), 'account state must not remount device-local preferences');
});
