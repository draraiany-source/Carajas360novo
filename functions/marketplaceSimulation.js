'use strict';
// Somente ledger fictício. Nunca importa gateway, carteira, repasse ou cashback reais.
const {MarketError}=require('./marketplace');
const {COMMISSION_RATE}=require('./orderPolicy');
const fail=(code,msg)=>{throw new MarketError(code,msg);};
const rateBps=Math.round(COMMISSION_RATE*10000);
const path=id=>'marketplaceSimulations/'+id;
const allowedOrder=o=>o.type==='marketplace' && o.status==='accepted' &&
  o.paymentStatus==='unpaid' && o.inventoryStatus==='reserved';
function split(total){
  if(!Number.isSafeInteger(total)||total<1||total>150000000000||!Number.isSafeInteger(total*rateBps))
    fail('failed-precondition','Total da reserva inválido.');
  const commissionCents=Math.floor((total*rateBps+5000)/10000);
  return {grossCents:total,commissionCents,sellerCents:total-commissionCents,rateBps};
}
function service(db,now=Date.now){
  async function run(uid,data){
    const orderId=data?.orderId,action=data?.action;
    if(typeof uid!=='string'||!uid||typeof orderId!=='string'||!/^mkt_[a-f0-9]{64}$/.test(orderId)||
      !['status','start','approve','decline','settle','reverse'].includes(action))
      fail('invalid-argument','Solicitação de simulação inválida.');
    return db.runTransaction(async tx=>{
      const o=await tx.get('orders/'+orderId),old=await tx.get(path(orderId));
      if(!o||o.type!=='marketplace'||typeof o.checkoutFingerprint!=='string')
        fail('not-found','Reserva não encontrada.');
      const buyer=o.clientId===uid,seller=o.providerId===uid;
      if(!buyer&&!seller)fail('permission-denied','Reserva de outro usuário.');
      if(old&&(old.simulated!==true||old.orderId!==orderId||old.clientId!==o.clientId||
          old.providerId!==o.providerId||old.grossCents!==o.totalCents))
        fail('failed-precondition','Ledger fictício inconsistente.');
      if(action==='status')return {ok:true,simulated:true,state:old||null,orderEligible:allowedOrder(o)};
      if(['start','approve','decline'].includes(action)&&!buyer)
        fail('permission-denied','Somente comprador simula pagamento.');
      if(action==='settle'&&!seller)fail('permission-denied','Somente lojista simula repasse.');
      if(action==='start'){
        const method=data.method;
        if(!['pix','card'].includes(method))fail('invalid-argument','Método fictício inválido.');
        if(!allowedOrder(o))fail('failed-precondition','Aceite e reserva sem pagamento obrigatórios.');
        if(old){
          if(old.method!==method)fail('already-exists','Simulação já iniciada com outro método.');
          return {ok:true,simulated:true,state:old,orderEligible:true,already:true};
        }
        const entry={simulated:true,orderId,clientId:o.clientId,providerId:o.providerId,storeId:o.storeId,
          ...split(o.totalCents),method,status:'pending',events:[{action:'start',actor:uid,at:now()}],
          simulatedPayoutCents:0,simulatedReversalCents:0};
        tx.set(path(orderId),entry);
        return {ok:true,simulated:true,state:entry,orderEligible:true};
      }
      if(!old)fail('failed-precondition','Inicie a simulação.');
      const target={approve:'approved',decline:'declined',settle:'settled',reverse:'reversed'}[action];
      if(old.status===target)return {ok:true,simulated:true,state:old,orderEligible:allowedOrder(o),already:true};
      if(action!=='reverse'&&!allowedOrder(o))fail('failed-precondition','Reserva cancelada ou indisponível.');
      if(action==='settle'){
        const f=await tx.get('marketplaceFulfillments/'+orderId);
        if(!f||f.simulated!==true||f.status!=='completed'||f.orderId!==orderId||f.clientId!==o.clientId||f.providerId!==o.providerId)
          fail('failed-precondition','Confirme a retirada ou entrega fictícia antes de simular repasse.');
      }
      const from={approve:['pending'],decline:['pending'],settle:['approved'],reverse:['approved','settled']}[action];
      if(!from.includes(old.status))fail('failed-precondition','Etapa fictícia não permitida.');
      const entry={...old,status:target,events:[...old.events,{action,actor:uid,at:now()}]};
      if(action==='settle')entry.simulatedPayoutCents=old.sellerCents;
      if(action==='reverse'){
        entry.simulatedReversalCents=old.grossCents;
        entry.simulatedPayoutReversalCents=old.simulatedPayoutCents;
      }
      tx.set(path(orderId),entry);
      return {ok:true,simulated:true,state:entry,orderEligible:allowedOrder(o)};
    });
  }
  return {run};
}
module.exports={service,split};
