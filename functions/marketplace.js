'use strict';
const {createHash,randomUUID}=require('node:crypto');
class MarketError extends Error {
  constructor(code,message){super(message);this.code=code;}
}
const fail=(code,message)=>{throw new MarketError(code,message)};
function id(v){if(typeof v!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(v))fail('invalid-argument','Identificador inválido.');return v;}
function cents(v){
  if(typeof v!=='number'||!Number.isFinite(v)||v<=0||v>1000000||
     Math.abs(v*100-Math.round(v*100))>0.00001)fail('invalid-argument','Preço inválido.');
  return Math.round(v*100);
}
function stock(v){if(!Number.isSafeInteger(v)||v<0||v>1000000)fail('invalid-argument','Estoque inválido.');return v;}
function itemsOf(v) {
  if(!v||typeof v!=='object'||Array.isArray(v))fail('invalid-argument','Carrinho inválido.');
  const items=Object.entries(v).map(([key,qty])=>{
    id(key);if(!Number.isSafeInteger(qty)||qty<1||qty>50)fail('invalid-argument','Quantidade inválida.');
    return [key,qty];
  }).sort(([a],[b])=>a.localeCompare(b));
  if(!items.length||items.length>30)fail('invalid-argument','Carrinho vazio ou grande demais.');
  return items;
}
const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const clip=(v,n)=>typeof v==='string'?v.trim().slice(0,n):'';
function activeCount(store){return Number.isSafeInteger(store.totalProducts)&&store.totalProducts>=0?store.totalProducts:0;}
async function releaseReservation(tx,o,orderId,now,reason){
  if(!Array.isArray(o.items)||!o.items.length||o.items.length>30)fail('failed-precondition','Reserva inconsistente.');
  const restores=[];
  for(const line of o.items){
    const productId=id(line.productId),qty=line.qty;
    if(!Number.isSafeInteger(qty)||qty<1||qty>50||restores.some(x=>x.productId===productId))fail('failed-precondition','Reserva inconsistente.');
    const p=await tx.get('products/'+productId);
    if(!p||p.storeId!==o.storeId)fail('failed-precondition','Produto da reserva precisa de revisão.');
    restores.push({productId,value:stock(stock(p.stock)+qty)});
  }
  for(const x of restores)tx.set('products/'+x.productId,{stock:x.value,updatedAt:now()},{merge:true});
  tx.set('orders/'+orderId,{status:'cancelled',inventoryStatus:'released',cancelledAt:now(),cancelReason:clip(reason,200)||'Cancelado'},{merge:true});
  return {ok:true,status:'cancelled'};
}
function service(db,now=()=>new Date().toISOString(),newId=randomUUID){
  async function checkout(uid,data) {
    id(uid); const key=id(data?.requestKey),items=itemsOf(data?.items),expected=data?.expectedTotalCents;
    if(!Number.isSafeInteger(expected)||expected<=0)fail('invalid-argument','Confirme o total do carrinho.');
    const fingerprint=digest([items,expected]),orderId='mkt_'+digest([uid,key]);
    return db.runTransaction(async tx=>{
      const prev=await tx.get('orders/'+orderId);
      if(prev){
        if(prev.clientId!==uid||prev.checkoutFingerprint!==fingerprint||prev.type!=='marketplace')fail('already-exists','Chave já utilizada para outro carrinho.');
        return {orderId,total:prev.price,status:prev.status,already:true,paymentStatus:prev.paymentStatus};
      }
      const products=[];
      for(const [productId,qty] of items){
        const p=await tx.get('products/'+productId);
        if(!p||p.active!==true)fail('failed-precondition','Produto indisponível. Atualize o carrinho.');
        if(stock(p.stock)<qty)fail('failed-precondition','Estoque insuficiente. Atualize o carrinho.');
        const regular=cents(p.price),promo=p.promoPrice==null?null:cents(p.promoPrice);
        if(promo!=null&&promo>=regular)fail('failed-precondition','Promoção inválida. Avise a loja.');
        const unitCents=promo??regular;
        products.push({productId,qty,p,unitCents});
      }
      const storeId=id(products[0].p.storeId);
      if(products.some(x=>x.p.storeId!==storeId))fail('failed-precondition','Finalize uma loja por vez.');
      const store=await tx.get('stores/'+storeId);
      if(!store||store.active!==true)fail('failed-precondition','Loja indisponível.');
      const seller=id(store.ownerId);
      if(seller===uid)fail('failed-precondition','Não compre da própria loja.');
      const total=products.reduce((v,x)=>v+x.qty*x.unitCents,0);
      if(!Number.isSafeInteger(total)||total!==expected)fail('failed-precondition','O preço mudou. Confira o total atualizado.');
      const snapshot=products.map(x=>({productId:x.productId,name:clip(x.p.name,120),qty:x.qty,
        unitCents:x.unitCents,lineCents:x.unitCents*x.qty}));
      for(const x of products)tx.set('products/'+x.productId,{stock:x.p.stock-x.qty,updatedAt:now()},{merge:true});
      tx.set('orders/'+orderId,{
        type:'marketplace',category:'marketplace',clientId:uid,providerId:seller,storeId,
        title:'Pedido '+clip(store.name,80),description:snapshot.map(x=>x.qty+'x '+x.name).join(', ').slice(0,500),
        items:snapshot,price:total/100,total:total/100,totalCents:total,status:'pending',
        paymentStatus:'unpaid',inventoryStatus:'reserved',payoutProcessed:false,checkoutFingerprint:fingerprint,
        fulfillment:'pickup_pending',createdAt:now()
      });
      return {orderId,total:total/100,status:'pending',paymentStatus:'unpaid',already:false};
    });
  }
  async function action(uid,data,isAdmin=false){
    id(uid);const orderId=id(data?.orderId),action=data?.action;
    if(!['accept','cancel','decline'].includes(action))fail('failed-precondition','Somente aceite e cancelamento sem pagamento estão disponíveis nesta revisão.');
    return db.runTransaction(async tx=>{
      const o=await tx.get('orders/'+orderId);
      if(!o||o.type!=='marketplace')fail('not-found','Pedido de marketplace não encontrado.');
      const buyer=o.clientId===uid,seller=o.providerId===uid;
      if(!buyer&&!seller&&!isAdmin)fail('permission-denied','Pedido de outro usuário.');
      if(action==='accept'){
        if(!seller&&!isAdmin)fail('permission-denied','Somente a loja aceita o pedido.');
        if(o.status==='accepted'&&o.inventoryStatus==='reserved'&&o.paymentStatus==='unpaid')return {ok:true,status:'accepted',already:true};
        if(o.status!=='pending'||o.inventoryStatus!=='reserved'||o.paymentStatus!=='unpaid')fail('failed-precondition','Pedido não disponível.');
        tx.set('orders/'+orderId,{status:'accepted',acceptedAt:now()},{merge:true});
        return {ok:true,status:'accepted'};
      }
      if(action==='decline'&&!seller&&!isAdmin)fail('permission-denied','Somente a loja recusa o pedido.');
      if(o.status==='cancelled'&&o.inventoryStatus==='released')return {ok:true,status:'cancelled',already:true};
      if(!['pending','accepted'].includes(o.status)||o.paymentStatus!=='unpaid'||o.inventoryStatus!=='reserved')
        fail('failed-precondition','Pedido pago, legado ou encerrado exige análise; estoque não alterado.');
      return releaseReservation(tx,o,orderId,now,data.reason);
    });
  }
  async function saveProduct(uid,data) {
    id(uid);const storeId=id(data?.storeId),existingId=data?.productId? id(data.productId):null,productId=existingId||id(newId());
    const price=cents(data.price),promo=data.promoPrice==null?null:cents(data.promoPrice),quantity=stock(data.stock);
    if(promo!=null&&promo>=price)fail('invalid-argument','Promoção deve ser menor que o preço.');
    const name=clip(data.name,120),category=clip(data.category,40);
    if(!name||!category)fail('invalid-argument','Nome e categoria obrigatórios.');
    return db.runTransaction(async tx=>{
      const store=await tx.get('stores/'+storeId),old=await tx.get('products/'+productId);
      if(!store||store.ownerId!==uid)fail('permission-denied','Loja de outro usuário.');
      if(existingId&&(!old||old.storeId!==storeId||old.active!==true))fail('not-found','Produto não disponível.');
      if(!existingId&&old)fail('already-exists','Produto já existente.');
      if(old&&data.expectedStock!==old.stock)fail('failed-precondition','Estoque mudou. Reabra o produto antes de salvar.');
      tx.set('products/'+productId,{storeId,storeName:clip(store.name,80),name,category,description:clip(data.description,1000),
        emoji:clip(data.emoji,16)||'📦',price:price/100,promoPrice:promo==null?null:promo/100,
        stock:quantity,active:true,updatedAt:now(),...(!old?{createdAt:now(),rating:0,totalReviews:0}: {})},{merge:Boolean(old)});
      if(!old)tx.set('stores/'+storeId,{totalProducts:activeCount(store)+1},{merge:true});
      return {productId};
    });
  }
  async function archive(uid,data){
    id(uid);const storeId=id(data?.storeId),productId=id(data?.productId);
    return db.runTransaction(async tx=>{
      const s=await tx.get('stores/'+storeId),p=await tx.get('products/'+productId);
      if(!s||s.ownerId!==uid||!p||p.storeId!==storeId)fail('permission-denied','Produto de outra loja.');
      if(p.active===false)return {ok:true,already:true};
      tx.set('products/'+productId,{active:false,updatedAt:now()},{merge:true});
      tx.set('stores/'+storeId,{totalProducts:Math.max(0,activeCount(s)-1)},{merge:true});
      return {ok:true};
    });
  }
  return {checkout,action,saveProduct,archive};
}
module.exports={service,MarketError,releaseReservation};
