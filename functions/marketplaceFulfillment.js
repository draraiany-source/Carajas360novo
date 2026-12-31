'use strict';
// Simulação isolada: não contém endereços, coordenadas, gateways ou entrega real.
const {MarketError}=require('./marketplace');
const fail=(code,message)=>{throw new MarketError(code,message);};
const validId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const driverValid=u=>u&&u.type==='deliverer'&&u.verified===true&&u.status==='active';
const eligible=(o,p)=>o.type==='marketplace'&&o.status==='accepted'&&o.inventoryStatus==='reserved'&&o.paymentStatus==='unpaid'&&
 p?.simulated===true&&p.clientId===o.clientId&&p.providerId===o.providerId&&p.grossCents===o.totalCents&&['approved','settled'].includes(p.status);
function service(db,now=Date.now){
 async function run(uid,data){
  const {orderId,action}=data||{};
  if(!validId(uid)||typeof orderId!=='string'||!/^mkt_[a-f0-9]{64}$/.test(orderId)||
    !['status','request','prepare','ready','assign','accept_driver','collect','arrive','handoff','confirm','cancel'].includes(action))
    fail('invalid-argument','Solicitação de logística fictícia inválida.');
  const path='marketplaceFulfillments/'+orderId;
  return db.runTransaction(async tx=>{
   const o=await tx.get('orders/'+orderId),p=await tx.get('marketplaceSimulations/'+orderId),old=await tx.get(path);
   if(!o||o.type!=='marketplace'||typeof o.checkoutFingerprint!=='string') fail('not-found','Reserva não encontrada.');
   if(old&&(old.simulated!==true||old.orderId!==orderId||old.clientId!==o.clientId||old.providerId!==o.providerId))
    fail('failed-precondition','Logística fictícia inconsistente.');
   const buyer=o.clientId===uid,seller=o.providerId===uid,driver=old?.driverId===uid;
   if(!buyer&&!seller&&!driver)fail('permission-denied','Reserva de outro usuário.');
   if(driver&&!driverValid(await tx.get('users/'+uid)))fail('permission-denied','Entregador fictício não habilitado.');
   const ok=eligible(o,p)&&p.orderId===orderId;
   const view=(state,already=false)=>({ok:true,simulated:true,state:state||null,eligible:ok,already,role:buyer?'buyer':seller?'seller':'driver'});
   if(action==='status')return view(old);
   const roles={request:buyer,prepare:seller,ready:seller,assign:seller,accept_driver:driver,collect:driver,arrive:driver,handoff:seller,confirm:buyer,cancel:buyer||seller};
   if(!roles[action])fail('permission-denied','Perfil sem autorização para esta etapa.');
   if(action==='request'){
    if(!['pickup','delivery'].includes(data.mode))fail('invalid-argument','Modo fictício inválido.');
    if(!ok)fail('failed-precondition','É necessária aprovação financeira fictícia e reserva válida.');
    if(old){if(old.mode!==data.mode)fail('already-exists','Modalidade já escolhida.');return view(old,true);}
    const entry={simulated:true,orderId,clientId:o.clientId,providerId:o.providerId,storeId:o.storeId,mode:data.mode,
     status:'requested',driverId:null,events:[{action,actor:uid,at:now()}]};
    tx.set(path,entry);return view(entry);
   }
   if(!old)fail('failed-precondition','Inicie a logística fictícia.');
   if(action!=='cancel'&&!ok)fail('failed-precondition','Reserva cancelada ou simulação financeira inválida.');
   const targets={prepare:'preparing',ready:'ready',assign:'assigned',accept_driver:'driver_accepted',collect:'in_transit',
    arrive:'arrived',handoff:'handed_off',confirm:'completed',cancel:'cancelled'};
   const target=targets[action];
   if(old.status===target){
    if(action==='assign'&&old.driverId!==data.driverId)fail('already-exists','Outro entregador já foi atribuído.');
    return view(old,true);
   }
   const from={prepare:['requested'],ready:['preparing'],assign:['ready'],accept_driver:['assigned'],collect:['driver_accepted'],
    arrive:['in_transit'],handoff:['ready'],confirm:old.mode==='pickup'?['handed_off']:['arrived'],
    cancel:['requested','preparing','ready','assigned','driver_accepted','in_transit','arrived','handed_off']}[action];
   if(!from.includes(old.status))fail('failed-precondition','Etapa fictícia fora de ordem.');
   if(['assign','accept_driver','collect','arrive'].includes(action)&&old.mode!=='delivery')fail('failed-precondition','Reserva de retirada.');
   if(action==='handoff'&&old.mode!=='pickup')fail('failed-precondition','Reserva de entrega.');
   const entry={...old,status:target,events:[...old.events,{action,actor:uid,at:now()}]};
   if(action==='assign'){
    if(!validId(data.driverId)||[o.clientId,o.providerId].includes(data.driverId))fail('invalid-argument','Entregador fictício distinto obrigatório.');
    if(!driverValid(await tx.get('users/'+data.driverId)))fail('failed-precondition','Entregador fictício ativo e verificado obrigatório.');
    entry.driverId=data.driverId;
   }
   tx.set(path,entry);return view(entry);
  });
 }
 return {run};
}
module.exports={service};
