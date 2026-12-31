'use strict';
// Projeção de leitura confiável, sem localização do visualizador nem consulta externa.
// Coleção nova escrita somente por backend futuro auditado; nunca confia no legado deliveries.
const {MarketError}=require('./marketplace');
const fail=(code,message)=>{throw new MarketError(code,message);};
const validId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const coord=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
function timeMs(v){
 if(Number.isSafeInteger(v))return v;
 if(v&&typeof v.toMillis==='function')return v.toMillis();
 return NaN;
}
function service(db,now=Date.now){
 async function read(uid,data){
  const orderId=data?.orderId,deliveryId=data?.deliveryId;
  if(!validId(uid)||!validId(orderId)||(deliveryId!=null&&!validId(deliveryId)))
   fail('invalid-argument','Pedido válido obrigatório.');
  return db.runTransaction(async tx=>{
   const o=await tx.get('orders/'+orderId);
   if(!o||![o.clientId,o.providerId].includes(uid))
    fail('permission-denied','Rastreamento indisponível para esta conta.');
   // Marketplace ainda não tem pagamento/entrega reais autorizados.
   if(o.type==='marketplace'||o.category==='marketplace')return {available:false,reason:'marketplace_blocked'};
   if(o.status!=='inProgress'||o.paymentStatus!=='paid')
    return {available:false,reason:'order_inactive'};
   if(!validId(o.providerId)||!validId(o.clientId)||o.clientId===o.providerId)
    return {available:false,reason:'order_inactive'};
   const t=await tx.get('deliveryTracking/'+orderId);
   if(!t||t.schemaVersion!==1||t.orderId!==orderId||t.clientId!==o.clientId||t.providerId!==o.providerId||
      !validId(t.deliveryId)||(deliveryId!=null&&t.deliveryId!==deliveryId))
    return {available:false,reason:'not_linked'};
   if(t.consent!==true||t.status!=='in_transit')return {available:false,reason:'not_sharing'};
   const observedAt=timeMs(t.observedAt),current=now();
   if(!coord(t.lat,-90,90)||!coord(t.lng,-180,180)||!Number.isSafeInteger(observedAt)||
      observedAt>current+5000||current-observedAt>120000)
    return {available:false,reason:'stale'};
   // Não devolve documentos de usuário, endereço, telefone, destino, rota ou ETA inventado.
   return {available:true,status:'in_transit',lat:t.lat,lng:t.lng,observedAt};
  });
 }
 return {read};
}
module.exports={service};
