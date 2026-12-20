'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {memoryDb}=require('./ai/firestore');
const {service}=require('./deliveryTracking');
const now=1000000;
function setup(orders={},tracking={}) {
 const o={type:'service',clientId:'buyer',providerId:'provider',status:'inProgress',paymentStatus:'paid',...orders};
 const t={schemaVersion:1,orderId:'o1',deliveryId:'d1',clientId:'buyer',providerId:'provider',status:'in_transit',consent:true,lat:-6.4,lng:-49.8,observedAt:now-1000,privateAddress:'never-return',...tracking};
 const db=memoryDb({'orders/o1':o,'deliveryTracking/o1':t,'deliveries/d1':{clientId:'intruder',lat:0,lng:0}});
 const s=service(db,()=>now);
 return {db,read:(uid='buyer',deliveryId='d1')=>s.read(uid,{orderId:'o1',deliveryId})};
}
test('rastreamento: projeção mínima, autorizada, recente sem mutações',async()=>{const {db,read}=setup();const before=db.dump();assert.deepEqual(await read(),{available:true,status:'in_transit',lat:-6.4,lng:-49.8,observedAt:999000});assert.equal((await read('provider')).available,true);assert.deepEqual(db.dump(),before);});
test('rastreamento: terceiro sem acesso, mesmo com entrega legada forjada',async()=>{const {read}=setup();await assert.rejects(()=>read('intruder'),e=>e.code==='permission-denied');});
test('rastreamento: marketplace bloqueado, inclusive categoria legada',async()=>{for(const o of [{type:'marketplace'},{category:'marketplace'}])assert.equal((await setup(o).read()).reason,'marketplace_blocked');});
test('rastreamento: pedido pendente, cancelado, concluído ou não pago bloqueado',async()=>{for(const o of [{status:'pending'},{status:'cancelled'},{status:'completed'},{paymentStatus:'unpaid'}])assert.equal((await setup(o).read()).reason,'order_inactive');});
test('rastreamento: dados sem consentimento ou fora de trânsito não retornam posição',async()=>{for(const t of [{consent:false},{consent:undefined},{status:'completed'}])assert.deepEqual(await setup({},t).read(),{available:false,reason:'not_sharing'});});
test('rastreamento: coordenadas inválidas, timestamps antigos ou futuros não vazam',async()=>{for(const t of [{lat:91},{lng:-181},{lat:'1'},{lat:NaN},{observedAt:now-120001},{observedAt:now+5001},{observedAt:'1000000'}])assert.deepEqual(await setup({},t).read(),{available:false,reason:'stale'});});
test('rastreamento: vínculo imutável do pedido e destinatário',async()=>{for(const t of [{orderId:'other'},{providerId:'outsider'},{clientId:'outsider'},{schemaVersion:0}])assert.equal((await setup({},t).read()).reason,'not_linked');assert.equal((await setup().read('buyer','wrong')).reason,'not_linked');});
test('rastreamento: legado não é usado como fallback, nem sem projeção',async()=>{const {db,read}=setup();await db.delete('deliveryTracking/o1');assert.deepEqual(await read(),{available:false,reason:'not_linked'});});
test('rastreamento: identificador malformado e pedido inexistente recusados',async()=>{const s=service(memoryDb());await assert.rejects(()=>s.read('buyer',{orderId:'../other'}),e=>e.code==='invalid-argument');await assert.rejects(()=>s.read('buyer',{orderId:'unknown'}),e=>e.code==='permission-denied');});
test('rastreamento: revogação de consentimento remove posição na próxima consulta',async()=>{const {db,read}=setup();assert.equal((await read()).available,true);await db.set('deliveryTracking/o1',{consent:false},{merge:true});assert.deepEqual(await read(),{available:false,reason:'not_sharing'});});
