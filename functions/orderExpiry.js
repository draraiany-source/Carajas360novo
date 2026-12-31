'use strict';
const {releaseReservation}=require('./marketplace');

function millis(value) {
  if(value && typeof value.toMillis==='function') return value.toMillis();
  if(value instanceof Date) return value.getTime();
  if(typeof value==='string' && /^\d{4}-\d\d-\d\dT/.test(value)) return Date.parse(value);
  return NaN;
}

// Exclusivamente invocado pelo agendamento interno, nunca pelo cliente.
// Revalida a data/status sob a mesma transação que devolve o estoque.
function service(db,now=()=>new Date().toISOString()) {
  return async function expire(orderId,cutoffMs) {
    if(!Number.isFinite(cutoffMs) || typeof orderId!=='string' || !orderId || orderId.includes('/'))
      throw new TypeError('Pedido ou corte inválido');
    return db.runTransaction(async tx=>{
      const o=await tx.get('orders/'+orderId);
      if(!o || o.status!=='pending' || !(millis(o.createdAt)<cutoffMs))
        return {expired:false,reason:'not_due'};
      if(o.payoutProcessed===true ||
        (o.paymentStatus!=null && o.paymentStatus!=='unpaid'))
        return {expired:false,reason:'payment_review'};
      if(o.type==='marketplace'){
        if(o.paymentStatus!=='unpaid'||o.inventoryStatus!=='reserved')
          return {expired:false,reason:'inventory_review'};
        await releaseReservation(tx,o,orderId,now,'Expirado automaticamente');
      }else{
        if(o.inventoryStatus==='reserved') return {expired:false,reason:'inventory_review'};
        tx.set('orders/'+orderId,{status:'cancelled',cancelReason:'Expirado automaticamente',cancelledAt:now()},{merge:true});
      }
      return {expired:true};
    });
  };
}

module.exports={service};
