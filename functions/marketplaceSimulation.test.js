'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {memoryDb}=require('./ai/firestore');
const market=require('./marketplace'),sim=require('./marketplaceSimulation');
const env=require('./environmentPolicy');
const local={APP_ENV:'local',MARKETPLACE_SIMULATION_ENABLED:'true',FUNCTIONS_EMULATOR:'true',GCLOUD_PROJECT:env.DEMO_PROJECT,FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080',FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9099',PAYMENTS_ENABLED:'false'};
test('simulação: somente emuladores demo com opt-in',()=>{
 assert.equal(env.marketplaceSimulationEnabled(local),true);
 for(const override of [{APP_ENV:'prod'},{APP_ENV:'homolog'},{MARKETPLACE_SIMULATION_ENABLED:'false'},{FUNCTIONS_EMULATOR:undefined},{GCLOUD_PROJECT:env.PROD_PROJECT},{GOOGLE_CLOUD_PROJECT:'other'},{FIREBASE_AUTH_EMULATOR_HOST:undefined},{FIRESTORE_EMULATOR_HOST:'remote:8080'},{PAYMENTS_ENABLED:'true'},{FIREBASE_CONFIG:'{}'}])assert.equal(env.marketplaceSimulationEnabled({...local,...override}),false);
});
test('simulação: divisão em centavos preserva total, inclusive arredondamento',()=>{
 for(const n of [1,2,3,7,100,999,10001,150000000000]){
  const r=sim.split(n);assert.equal(r.commissionCents+r.sellerCents,n);assert.equal(r.rateBps,1500);
 }
 assert.equal(sim.split(999).commissionCents,150);assert.equal(sim.split(999).sellerCents,849);
 for(const n of [0,-1,NaN,1.5,150000000001])assert.throws(()=>sim.split(n),e=>e.code==='failed-precondition');
});
async function setup(accept=true){
 const db=memoryDb({'stores/s1':{ownerId:'seller',active:true,name:'Loja'},'products/p1':{storeId:'s1',active:true,stock:2,price:9.99,name:'QA'},'wallets/buyer':{balance:100},'wallets/seller':{balance:50},'payments/real-fixture':{status:'pending'},'transactions/real-fixture':{amount:100}});
 const m=market.service(db),s=sim.service(db,()=>123),{orderId}=await m.checkout('buyer',{items:{p1:1},expectedTotalCents:999,requestKey:'qa'});
 if(accept)await m.action('seller',{orderId,action:'accept'});
 const run=(uid,action,method)=>s.run(uid,{orderId,action,method});
 const nonLedger=()=>Object.fromEntries(Object.entries(db.dump()).filter(([k])=>!k.startsWith('marketplaceSimulations/')&&!k.startsWith('marketplaceFulfillments/')));
 const finish=async()=>{const f=require('./marketplaceFulfillment').service(db,()=>123);for(const [uid,action] of [['buyer','request'],['seller','prepare'],['seller','ready'],['seller','handoff'],['buyer','confirm']])await f.run(uid,{orderId,action,mode:'pickup'});};
 return {db,m,orderId,run,nonLedger,finish};
}
const rejects=(fn,code)=>assert.rejects(fn,e=>e.code===code);
test('simulação: exige aceite, não altera reserva',async()=>{const {run,nonLedger}=await setup(false);const before=nonLedger();await rejects(()=>run('buyer','start','pix'),'failed-precondition');assert.deepEqual(nonLedger(),before);});
test('simulação: jornada PIX, aprovação e repasse somente fictícios',async()=>{const {run,nonLedger,finish}=await setup();const before=nonLedger();assert.equal((await run('buyer','start','pix')).state.status,'pending');assert.equal((await run('buyer','approve')).state.status,'approved');await rejects(()=>run('seller','settle'),'failed-precondition');await finish();const r=await run('seller','settle');assert.equal(r.state.status,'settled');assert.equal(r.state.simulatedPayoutCents,849);assert.equal(r.state.commissionCents,150);assert.deepEqual(nonLedger(),before);});
test('simulação: cartão recusado, sem repasse nem novo crédito',async()=>{const {run,nonLedger}=await setup();const before=nonLedger();await run('buyer','start','card');await run('buyer','decline');await rejects(()=>run('seller','settle'),'failed-precondition');await rejects(()=>run('buyer','approve'),'failed-precondition');assert.deepEqual(nonLedger(),before);});
test('simulação: terceiro não consulta nem altera; papéis separados',async()=>{const {run,db}=await setup();const before=db.dump();await rejects(()=>run('other','status'),'permission-denied');await rejects(()=>run('seller','start','pix'),'permission-denied');await rejects(()=>run('buyer','settle'),'permission-denied');assert.deepEqual(db.dump(),before);await run('buyer','start','pix');await rejects(()=>run('seller','approve'),'permission-denied');});
test('simulação: início, aceite e repasse concorrentes não duplicam eventos',async()=>{const {run,finish}=await setup();await Promise.all([run('buyer','start','pix'),run('buyer','start','pix')]);await Promise.all([run('buyer','approve'),run('buyer','approve')]);await finish();const r=await Promise.all([run('seller','settle'),run('seller','settle')]);assert.equal(r.filter(x=>x.already).length,1);assert.equal(r[0].state.events.length,3);});
test('simulação: método inválido e troca de método são recusados',async()=>{const {run}=await setup();await rejects(()=>run('buyer','start','wallet'),'invalid-argument');await run('buyer','start','card');await rejects(()=>run('buyer','start','pix'),'already-exists');});
test('simulação: estorno após repasse preserva trilha e não mexe em saldo',async()=>{const {run,nonLedger,finish}=await setup();const before=nonLedger();await run('buyer','start','pix');await run('buyer','approve');await finish();await run('seller','settle');const r=await run('buyer','reverse');assert.equal(r.state.simulatedReversalCents,999);assert.equal(r.state.simulatedPayoutReversalCents,849);assert.equal((await run('seller','reverse')).already,true);assert.deepEqual(nonLedger(),before);});
test('simulação: cancelamento real da reserva bloqueia repasse fictício; estorno permitido',async()=>{const {run,m,orderId,db}=await setup();await run('buyer','start','pix');await run('buyer','approve');await m.action('buyer',{orderId,action:'cancel'});await rejects(()=>run('seller','settle'),'failed-precondition');assert.equal((await run('buyer','reverse')).state.status,'reversed');assert.equal((await db.get('products/p1')).stock,2);assert.equal((await db.get('orders/'+orderId)).paymentStatus,'unpaid');});
test('simulação: não aceita ordem legada ou valor inconsistente',async()=>{const {run,db,orderId}=await setup();await db.set('orders/'+orderId,{totalCents:0},{merge:true});await rejects(()=>run('buyer','start','pix'),'failed-precondition');await db.set('orders/'+orderId,{type:'service'},{merge:true});await rejects(()=>run('buyer','status'),'not-found');});
test('simulação: disputa entre aprovação e recusa gera um único resultado',async()=>{const {run}=await setup();await run('buyer','start','card');const r=await Promise.allSettled([run('buyer','approve'),run('buyer','decline')]);assert.equal(r.filter(x=>x.status==='fulfilled').length,1);assert.equal((await run('buyer','status')).state.events.length,2);});
