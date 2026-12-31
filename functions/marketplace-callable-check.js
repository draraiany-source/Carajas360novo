'use strict';
// Integração HTTP contra Auth, Firestore e Functions emuladores demo.
// Nenhum gateway externo, token real, cartão, Pix real ou dados pessoais.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const PROJECT = 'demo-carajas360';
const DB = 'http://127.0.0.1:8080/v1/projects/'+PROJECT+'/databases/(default)/documents/';
const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key';
const FN = 'http://127.0.0.1:5001/'+PROJECT+'/us-central1/';
let count=0;
function safety(env) {
  for (const [name,expected] of Object.entries({
    RUN_MARKETPLACE_CALLABLE:'1', GCLOUD_PROJECT:PROJECT, GOOGLE_CLOUD_PROJECT:PROJECT,
    FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9099', FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080',
    APP_ENV:'local', PAYMENTS_ENABLED:'false', AI_ENABLED:'false', PUSH_ENABLED:'false',
    MARKETPLACE_SIMULATION_ENABLED:'true',
  })) assert.equal(env[name],expected,'Execução recusada: '+name);
  for(const k of ['FIREBASE_CONFIG','FIREBASE_TOKEN','GOOGLE_APPLICATION_CREDENTIALS','MERCADOPAGO_ACCESS_TOKEN','OPENAI_API_KEY','GEMINI_API_KEY'])
    assert.ok(!env[k],'Execução recusada: credencial/configuração '+k);
}
async function request(url,method='GET',token=null,data) {
  assert.match(url,/^http:\/\/127\.0\.0\.1:(8080|9099|5001)\//);
  const response=await fetch(url,{method,redirect:'error',signal:AbortSignal.timeout(45000),
    headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
    ...(data===undefined?{}:{body:JSON.stringify(data)})});
  const text=await response.text();
  let json;try{json=JSON.parse(text)}catch{throw Error('Resposta não JSON (HTTP '+response.status+')');}
  return {status:response.status,json};
}
function val(x){
  if(typeof x==='string')return {stringValue:x};
  if(typeof x==='boolean')return {booleanValue:x};
  if(typeof x==='number')return Number.isInteger(x)?{integerValue:String(x)}:{doubleValue:x};
  if(x===null)return {nullValue:null};
  throw Error('Fixture inválida');
}
function pass(label){count++;console.log('PASS_CALLABLE '+count+' '+label);}
function ok(r,label){assert.equal(r.status,200,label+' HTTP '+r.status+' '+JSON.stringify(r.json).slice(0,250));return r.json;}
async function account(role,suffix){
  const a=ok(await request(AUTH,'POST',null,{email:role+'-'+suffix+'@example.test',password:'QA-only-123!',returnSecureToken:true}),'Auth demo');
  assert.ok(a.localId&&a.idToken);return {id:a.localId,token:a.idToken};
}
async function seed(path,fields){
  ok(await request(DB+path,'PATCH','owner',{fields:Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,val(v)]))}),'Fixture '+path);
}
async function doc(path,token='owner'){
  return ok(await request(DB+path,'GET',token),'Leitura '+path).fields;
}
async function list(path){
  const r=ok(await request(DB+path,'GET','owner'),'Coleção '+path);return r.documents||[];
}
async function call(name,account,data,status=null){
  const r=await request(FN+name,'POST',account?.token,{data});
  if(status){assert.equal(r.json.error?.status,status,name+' HTTP '+r.status+' '+JSON.stringify(r.json).slice(0,250));assert.ok(r.status>=400);return r.json.error;}
  const j=ok(r,name);assert.ok(j.result && !j.error,name+' sem resultado');return j.result;
}
async function journey(){
  safety(process.env);
  const suffix=randomUUID().slice(0,8);
  const [buyer,seller,other,driver]=await Promise.all(['buyer','seller','other','driver'].map(role=>account(role,suffix)));
  for (const [a,type] of [[buyer,'client'],[seller,'company'],[other,'client'],[driver,'deliverer']])
    await seed('users/'+a.id,{type,name:'QA '+type,verified:type==='deliverer',status:'active',xp:50});
  const store='qa-'+suffix;
  await seed('stores/'+store,{ownerId:seller.id,name:'Loja QA',active:true,totalProducts:0});
  await seed('wallets/'+buyer.id,{userId:buyer.id,balance:100});
  await seed('wallets/'+seller.id,{userId:seller.id,balance:50});
  pass('quatro contas fictícias e loja isolada');
  const product={storeId:store,name:'Produto QA',category:'outros',stock:2,price:10};
  await call('saveMarketplaceProduct',other,product,'PERMISSION_DENIED');pass('terceiro não cadastra produto de outra loja');
  const {productId}=await call('saveMarketplaceProduct',seller,product);
  assert.ok(productId);
  const savedProduct=await doc('products/'+productId);
  assert.equal(savedProduct.stock.integerValue,'2');
  assert.ok(savedProduct.createdAt?.timestampValue,'Criação deve gravar timestamp Firestore');
  assert.ok(savedProduct.updatedAt?.timestampValue,'Atualização deve gravar timestamp Firestore');
  assert.equal((await doc('stores/'+store)).totalProducts.integerValue,'1');pass('lojista cadastra produto e contador real');
  const orderInput={items:{[productId]:1},expectedTotalCents:1000,requestKey:'qa-'+suffix};
  await call('createMarketplaceOrder',null,orderInput,'UNAUTHENTICATED');pass('anônimo não compra');
  await call('createMarketplaceOrder',buyer,{...orderInput,expectedTotalCents:1},'FAILED_PRECONDITION');
  assert.equal((await doc('products/'+productId)).stock.integerValue,'2');pass('preço adulterado recusado, estoque intacto');
  const attempts=await Promise.all([call('createMarketplaceOrder',buyer,orderInput),call('createMarketplaceOrder',buyer,orderInput)]);
  const orderId=attempts[0].orderId;
  assert.equal(attempts[1].orderId,orderId);assert.equal(attempts.filter(x=>x.already===true).length,1);
  assert.equal((await doc('products/'+productId)).stock.integerValue,'1');
  assert.equal((await list('orders')).filter(x=>x.fields?.clientId?.stringValue===buyer.id).length,1);
  pass('dupla reserva concorrente gera só um pedido e uma baixa');
  await call('createMarketplaceOrder',other,{items:{[productId]:2},expectedTotalCents:2000,requestKey:'no-stock-'+suffix},'FAILED_PRECONDITION');
  assert.equal((await doc('products/'+productId)).stock.integerValue,'1');pass('estoque insuficiente não grava reserva');
  await call('transitionOrder',other,{orderId,action:'accept'},'PERMISSION_DENIED');pass('terceiro não aceita pedido');
  const pay=(a,action,method)=>call('simulateMarketplacePayment',a,{orderId,action,...(method?{method}:{})});
  const fulfill=(a,action,extra={})=>call('simulateMarketplaceFulfillment',a,{orderId,action,...extra});
  await call('simulateMarketplacePayment',buyer,{orderId,action:'start',method:'pix'},'FAILED_PRECONDITION');pass('simulação exige aceite da loja');
  assert.equal((await call('transitionOrder',seller,{orderId,action:'accept'})).status,'accepted');pass('lojista aceita reserva real no Firestore demo');
  const before=await Promise.all([doc('orders/'+orderId),doc('products/'+productId),doc('wallets/'+buyer.id),doc('wallets/'+seller.id),list('payments'),list('transactions')]);
  await call('simulateMarketplacePayment',other,{orderId,action:'status'},'PERMISSION_DENIED');pass('terceiro não consulta ledger');
  assert.equal((await pay(buyer,'start','pix')).state.status,'pending');pass('PIX exclusivamente fictício inicia');
  assert.equal((await pay(buyer,'approve')).state.status,'approved');pass('PIX fictício aprovado');
  assert.equal((await pay(buyer,'approve')).already,true);pass('aprovação repetida idempotente');
  await call('simulateMarketplacePayment',seller,{orderId,action:'settle'},'FAILED_PRECONDITION');pass('repasse exige confirmação de recebimento');
  assert.equal((await fulfill(buyer,'request',{mode:'delivery'})).state.status,'requested');pass('solicitação de logística fictícia');
  await call('simulateMarketplaceFulfillment',other,{orderId,action:'status'},'PERMISSION_DENIED');pass('terceiro não consulta logística');
  for(const [a,action,status,extra] of [
    [seller,'prepare','preparing'],[seller,'ready','ready'],[seller,'assign','assigned',{driverId:driver.id}],
    [driver,'accept_driver','driver_accepted'],[driver,'collect','in_transit'],[driver,'arrive','arrived'],
    [buyer,'confirm','completed'],
  ]){const r=await fulfill(a,action,extra);assert.equal(r.state.status,status);pass('logística fictícia '+action);}
  const settled=await pay(seller,'settle');
  assert.equal(settled.state.status,'settled');assert.equal(settled.state.commissionCents,150);assert.equal(settled.state.simulatedPayoutCents,850);
  pass('repasse simulado 850 centavos e comissão 150');
  assert.equal((await pay(seller,'settle')).already,true);pass('repasse simulado não duplica');
  const reversed=await pay(buyer,'reverse');
  assert.equal(reversed.state.status,'reversed');assert.equal(reversed.state.simulatedReversalCents,1000);
  pass('estorno exclusivamente fictício');
  assert.equal((await request(DB+'marketplaceSimulations/'+orderId,'GET',buyer.token)).status,403);
  pass('SDK cliente não acessa ledger diretamente');
  // Gate fechado antes de qualquer acesso a gateway externo.
  await call('generatePix',buyer,{orderId,purpose:'order'},'FAILED_PRECONDITION');
  await call('processCardPayment',buyer,{orderId},'FAILED_PRECONDITION');
  await call('payOrderWithWallet',buyer,{orderId},'FAILED_PRECONDITION');
  pass('Pix/cartão reais e débito de carteira marketplace recusados');
  const after=await Promise.all([doc('orders/'+orderId),doc('products/'+productId),doc('wallets/'+buyer.id),doc('wallets/'+seller.id),list('payments'),list('transactions')]);
  assert.deepEqual(after,before);pass('pedido, estoque, carteiras, pagamentos e transações intactos durante simulação');
  assert.equal((await call('transitionOrder',buyer,{orderId,action:'cancel'})).status,'cancelled');
  assert.equal((await doc('products/'+productId)).stock.integerValue,'2');pass('cancelamento devolve estoque');
  await call('transitionOrder',buyer,{orderId,action:'cancel'});
  assert.equal((await doc('products/'+productId)).stock.integerValue,'2');pass('cancelamento repetido não duplica estoque');
  // O agendamento usa o mesmo serviço; exercita a transação diretamente
  // no Firestore demo, sem disparar o agendamento ou criar função pública.
  const expiredOrder=await call('createMarketplaceOrder',buyer,{...orderInput,requestKey:'expiry-'+suffix});
  const expiryId=expiredOrder.orderId;
  const oldTime=new Date(Date.now()-8*86400000).toISOString();
  ok(await request(DB+'orders/'+expiryId+'?updateMask.fieldPaths=createdAt','PATCH','owner',
    {fields:{createdAt:{timestampValue:oldTime}}}),'Fixture ordem antiga');
  const {initializeApp,deleteApp}=require('firebase-admin/app');
  const {getFirestore,FieldValue}=require('firebase-admin/firestore');
  const {adminDb}=require('./ai/firestore');
  const {withTransaction}=require('./platform/registry');
  const adminApp=initializeApp({projectId:PROJECT},'qa-expiry');
  try{
    const firestore=getFirestore(adminApp);
    const expire=require('./orderExpiry').service(withTransaction(firestore,adminDb(firestore)),()=>FieldValue.serverTimestamp());
    const cutoff=Date.now()-7*86400000;
    const outcomes=await Promise.all([expire(expiryId,cutoff),expire(expiryId,cutoff)]);
    assert.equal(outcomes.filter(x=>x.expired).length,1);
    assert.equal((await doc('products/'+productId)).stock.integerValue,'2');
    const expired=await doc('orders/'+expiryId);
    assert.equal(expired.status.stringValue,'cancelled');
    assert.equal(expired.inventoryStatus.stringValue,'released');
    assert.ok(expired.cancelledAt.timestampValue);
    pass('expiração automática concorrente restaura estoque uma vez no Firestore demo');
  }finally{await deleteApp(adminApp);}
  console.log('CONCLUÍDO: '+count+' verificações contra Auth, Firestore e Functions emulados.');
}
module.exports={safety};
if(require.main===module)journey().catch(e=>{console.error('FAIL_CALLABLE:',e.message);process.exitCode=1;});
