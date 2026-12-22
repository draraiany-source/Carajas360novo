'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {memoryDb}=require('./ai/firestore');
const {service}=require('./orderExpiry');
const {service:market}=require('./marketplace');
const cutoff=Date.parse('2026-12-12T00:00:00Z');
const now=()=> '2026-12-19T00:00:00Z';
const order={type:'marketplace',status:'pending',createdAt:'2026-12-10T00:00:00Z',paymentStatus:'unpaid',inventoryStatus:'reserved',storeId:'s',clientId:'buyer',providerId:'seller',items:[{productId:'p',qty:2}],payoutProcessed:false};
const product={storeId:'s',stock:1,active:true};
function setup(o=order,p=product){const db=memoryDb({'orders/o':o,'products/p':p,'wallets/buyer':{balance:20}});return {db,expire:service(db,now)};}
test('expiração devolve reserva uma vez: concorrência e repetição',async()=>{
 const {db,expire}=setup();
 const results=await Promise.all([expire('o',cutoff),expire('o',cutoff)]);
 assert.equal(results.filter(r=>r.expired).length,1);
 assert.equal((await db.get('products/p')).stock,3);
 const o=await db.get('orders/o');assert.equal(o.status,'cancelled');assert.equal(o.inventoryStatus,'released');
 assert.equal((await db.get('wallets/buyer')).balance,20);
 assert.equal((await expire('o',cutoff)).expired,false);
});
test('pedido aceito durante disputa de expiração nunca tem reserva cancelada indevidamente',async()=>{
 const {db,expire}=setup();
 const m=market(db,now);
 await m.action('seller',{orderId:'o',action:'accept'});
 assert.equal((await expire('o',cutoff)).expired,false);
 assert.equal((await db.get('products/p')).stock,1);
 assert.equal((await db.get('orders/o')).status,'accepted');
});
test('pedido recente, data inválida ou paga nunca expira',async()=>{
 for(const extra of [{createdAt:'2026-12-12T00:00:00Z'},{createdAt:'invalida'},{paymentStatus:'paid'},{paymentStatus:'pending'},{payoutProcessed:true},{inventoryStatus:null}]){
  const {db,expire}=setup({...order,...extra});const before=db.dump();
  assert.equal((await expire('o',cutoff)).expired,false);assert.deepEqual(db.dump(),before);
 }
});
test('produto ausente ou de outra loja: transação não devolve estoque parcialmente',async()=>{
 for(const p of [null,{...product,storeId:'other'}]){
  const {db,expire}=setup(order,p);const before=db.dump();
  await assert.rejects(expire('o',cutoff),e=>e.code==='failed-precondition');
  assert.deepEqual(db.dump(),before);
 }
});
test('serviço legado pendente expira sem estoque; reserva ambígua é preservada',async()=>{
 const o={type:'service',status:'pending',createdAt:order.createdAt};
 const {db,expire}=setup(o);
 assert.equal((await expire('o',cutoff)).expired,true);
 assert.equal((await db.get('products/p')).stock,1);
 const ambiguous=setup({...o,inventoryStatus:'reserved'});
 assert.equal((await ambiguous.expire('o',cutoff)).expired,false);
});
