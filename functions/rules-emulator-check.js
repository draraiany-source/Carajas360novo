'use strict';
// Real REST calls to local Auth and Firestore emulators only. No SDK or cloud keys.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const project = 'demo-carajas360';
const authOrigin = 'http://127.0.0.1:9099';
const dbOrigin = 'http://127.0.0.1:8080';
const base = dbOrigin + '/v1/projects/' + project + '/databases/(default)/documents/';
const suffix = randomUUID().slice(0, 8);
let passed = 0;

function safety(env) {
  if (env.RUN_RULES_EMULATOR !== '1' ||
      env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080' ||
      env.FIREBASE_AUTH_EMULATOR_HOST !== '127.0.0.1:9099' ||
      env.GCLOUD_PROJECT !== project ||
      (env.GOOGLE_CLOUD_PROJECT && env.GOOGLE_CLOUD_PROJECT !== project) ||
      env.FIREBASE_CONFIG)
    throw Error('Recusado: use somente os emuladores locais e o projeto demo-carajas360.');
}
function value(v) {
  if (Array.isArray(v)) return {arrayValue:{values:v.map(value)}};
  if (typeof v === 'boolean') return {booleanValue:v};
  if (typeof v === 'number') return Number.isInteger(v) ? {integerValue:String(v)} : {doubleValue:v};
  if (typeof v === 'string') return {stringValue:v};
  if (v === null) return {nullValue:null};
  throw Error('Tipo de fixture não suportado');
}
async function request(url, method, token, body) {
  return fetch(url, {method, redirect:'error', signal:AbortSignal.timeout(5000),
    headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
    ...(body?{body:JSON.stringify(body)}:{})});
}
async function account(role) {
  const response = await request(authOrigin + '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key','POST',null,
    {email:role+'-'+suffix+'@example.test',password:'Qa-only-123!',returnSecureToken:true});
  assert.equal(response.status,200,'signup emulator');
  const data=await response.json();
  return {id:data.localId,token:data.idToken};
}
async function write(path, data, token, update=false) {
  const query = update ? '?' + Object.keys(data).map(k=>'updateMask.fieldPaths='+encodeURIComponent(k)).join('&') : '';
  return request(base+path+query,'PATCH',token,{fields:Object.fromEntries(Object.entries(data).map(([k,v])=>[k,value(v)]))});
}
async function expect(label, task, allowed=true) {
  const r=await task;
  const result=await r.text();
  if (allowed) assert.ok(r.ok,label+' HTTP '+r.status+' '+result.slice(0,200));
  else assert.equal(r.status,403,label+' deve ser PERMISSION_DENIED: '+result.slice(0,200));
  passed++;
  console.log('PASS',label);
}
async function run() {
  safety(process.env);
  const [client,provider,company,other,admin]=await Promise.all(['client','provider','company','other','admin'].map(account));
  const u=a=>'users/'+a.id;
  const co='companies/co-'+suffix, co2='companies/co2-'+suffix;
  const ct='contracts/ct-'+suffix, store='stores/s-'+suffix, store2='stores/s2-'+suffix;
  const product='products/p-'+suffix, order='orders/o-'+suffix, appt='appointments/a-'+suffix;
  const profile='providers/'+provider.id, review='reviews/o-'+suffix+'_'+client.id;
  const members=[client.id,provider.id].sort(), room='chatRooms/'+members.join('_');
  const msg=room+'/messages/m-'+suffix;
  await expect('cliente cadastra próprio perfil',write(u(client),{type:'client',name:'Cliente QA'},client.token));
  await expect('prestador não pode forjar verificação no cadastro',write(u(provider),{type:'provider',verified:true},provider.token),false);
  await expect('prestador cadastra perfil',write(u(provider),{type:'provider',name:'Prestador QA'},provider.token));
  await expect('empresa cadastra perfil',write(u(company),{type:'company',name:'Empresa QA'},company.token));
  await expect('terceiro não pode cadastrar admin',write(u(other),{type:'admin'},other.token),false);
  await expect('terceiro não pode criar role admin',write(u(other),{type:'client',roles:['admin']},other.token),false);
  await expect('terceiro não pode criar plano pago',write(u(other),{type:'client',plan:'premium'},other.token),false);
  await expect('outro cliente cadastra perfil',write(u(other),{type:'client',name:'Outro QA'},other.token));
  await expect('admin fictício preparado por emulador',write(u(admin),{type:'admin',name:'Admin QA'},'owner'));
  await expect('cliente lê próprio perfil',request(base+u(client),'GET',client.token));
  await expect('cliente não lê outro cadastro',request(base+u(provider),'GET',client.token),false);
  await expect('admin lê cadastro',request(base+u(provider),'GET',admin.token));
  await expect('cliente não eleva tipo',write(u(client),{type:'admin'},client.token,true),false);
  await expect('prestador não forja registro profissional',write(profile,{userId:provider.id,registrationVerified:true},provider.token),false);
  await expect('prestador não forja avaliação',write(profile,{userId:provider.id,rating:5},provider.token),false);
  await expect('prestador cria perfil pendente',write(profile,{userId:provider.id,verified:false,active:false,rating:0,totalReviews:0},provider.token));
  await expect('prestador não aprova cadastro',write(profile,{verified:true,active:true},provider.token,true),false);
  await expect('admin não aprova direto pelo Firestore',write(profile,{verified:true,active:true},admin.token,true),false);
  await expect('prestador não publica link de identidade',write(profile,{documentUrl:'https://example.test/fake'},provider.token,true),false);
  const privateDoc='providerDocuments/'+provider.id;
  await expect('prestador não forja envio privado',write(privateDoc,{status:'approved',userId:provider.id},provider.token),false);
  await expect('admin não forja envio privado',write(privateDoc,{status:'approved',userId:provider.id},admin.token),false);
  await expect('envio fictício preparado em emulador',write(privateDoc,{status:'pending',userId:provider.id},'owner'));
  await expect('prestador lê seu envio privado',request(base+privateDoc,'GET',provider.token));
  await expect('admin lê envio privado',request(base+privateDoc,'GET',admin.token));
  await expect('cliente não lê envio privado',request(base+privateDoc,'GET',client.token),false);
  await expect('anônimo não lê envio privado',request(base+privateDoc,'GET',null),false);
  await expect('empresa cria cadastro',write(co,{ownerId:company.id,verified:false,plan:'free'},company.token));
  await expect('outra empresa fictícia criada',write(co2,{ownerId:other.id,verified:false},other.token));
  await expect('empresa cria contrato próprio',write(ct,{companyId:'co-'+suffix,title:'Contrato QA'},company.token));
  await expect('outra empresa não sequestra contrato',write(ct,{companyId:'co2-'+suffix},other.token,true),false);
  await expect('empresa não transfere contrato',write(ct,{companyId:'co2-'+suffix},company.token,true),false);
  await expect('empresa edita próprio contrato',write(ct,{title:'Contrato atualizado'},company.token,true));
  await expect('empresa cria loja',write(store,{ownerId:company.id},company.token));
  await expect('outro cria loja',write(store2,{ownerId:other.id},other.token));
  await expect('não cria loja verificada',write('stores/forged-'+suffix,{ownerId:company.id,verified:true},company.token),false);
  await expect('não cria loja com contador forjado',write('stores/forged-count-'+suffix,{ownerId:company.id,totalProducts:999},company.token),false);
  await expect('lojista não altera verificação',write(store,{verified:true},company.token,true),false);
  await expect('lojista não altera contador',write(store,{totalProducts:999},company.token,true),false);
  await expect('lojista não forja avaliação',write(store,{rating:5,totalReviews:999},company.token,true),false);
  await expect('lojista não reativa loja diretamente',write(store,{active:true},company.token,true),false);
  await expect('lojista edita informações públicas',write(store,{name:'Loja revisada'},company.token,true));
  await expect('lojista não exclui loja com histórico',request(base+store,'DELETE',company.token),false);
  await expect('empresa não muda titular da loja',write(store,{ownerId:other.id},company.token,true),false);
  await expect('empresa não cria produto diretamente',write(product,{storeId:'s-'+suffix,name:'Produto QA'},company.token),false);
  await expect('produto fictício preparado pelo backend',write(product,{storeId:'s-'+suffix,name:'Produto QA',stock:2},'owner'));
  await expect('empresa não altera estoque diretamente',write(product,{stock:999},company.token,true),false);
  const marketOrder='orders/market-reserved-'+suffix;
  await expect('reserva fictícia preparada pelo backend',write(marketOrder,{type:'marketplace',category:'marketplace',storeId:'s-'+suffix,clientId:client.id,providerId:company.id,status:'pending',paymentStatus:'unpaid'},'owner'));
  const simDoc='marketplaceSimulations/market-reserved-'+suffix;
  await expect('ledger fictício preparado pelo backend',write(simDoc,{simulated:true,clientId:client.id,providerId:company.id,status:'pending'},'owner'));
  await expect('comprador não lê ledger pela SDK direta',request(base+simDoc,'GET',client.token),false);
  await expect('lojista não lê ledger pela SDK direta',request(base+simDoc,'GET',company.token),false);
  await expect('comprador não aprova simulação diretamente',write(simDoc,{status:'approved'},client.token,true),false);
  await expect('lojista não grava repasse diretamente',write(simDoc,{status:'settled'},company.token,true),false);
  const fulfillmentDoc='marketplaceFulfillments/market-reserved-'+suffix;
  await expect('logística fictícia preparada pelo backend',write(fulfillmentDoc,{simulated:true,clientId:client.id,providerId:company.id,status:'requested'},'owner'));
  await expect('comprador não lê logística diretamente',request(base+fulfillmentDoc,'GET',client.token),false);
  await expect('lojista não modifica logística diretamente',write(fulfillmentDoc,{status:'completed'},company.token,true),false);
  await expect('terceiro não cria logística diretamente',write('marketplaceFulfillments/forged-'+suffix,{simulated:true,status:'completed'},other.token),false);
  const legacyDelivery='deliveries/qa-'+suffix,trackingDoc='deliveryTracking/qa-'+suffix;
  await expect('entrega legada fictícia preparada pelo backend',write(legacyDelivery,{clientId:client.id,driverId:provider.id,status:'in_transit'},'owner'));
  await expect('cliente não lê posição legada diretamente',request(base+legacyDelivery,'GET',client.token),false);
  await expect('prestador não altera posição legada diretamente',write(legacyDelivery,{lat:0,lng:0},provider.token,true),false);
  await expect('cliente não cria entrega legada',write('deliveries/forged-'+suffix,{clientId:client.id,driverId:client.id},client.token),false);
  await expect('projeção fictícia preparada pelo backend',write(trackingDoc,{clientId:client.id,providerId:provider.id,schemaVersion:1},'owner'));
  await expect('prestador não lê projeção diretamente',request(base+trackingDoc,'GET',provider.token),false);
  await expect('cliente não forja projeção diretamente',write(trackingDoc,{consent:true,lat:0,lng:0},client.token,true),false);
  await expect('comprador lê sua reserva',request(base+marketOrder,'GET',client.token));
  await expect('lojista lê reserva própria',request(base+marketOrder,'GET',company.token));
  await expect('outro lojista não lê reserva',request(base+marketOrder,'GET',other.token),false);
  await expect('lojista não confirma status diretamente',write(marketOrder,{status:'accepted'},company.token,true),false);
  await expect('comprador não confirma pagamento diretamente',write(marketOrder,{paymentStatus:'paid'},client.token,true),false);
  await expect('cliente não cria pedido marketplace diretamente',write('orders/mkt-'+suffix,{clientId:client.id,providerId:company.id,type:'marketplace',status:'pending',paymentStatus:'unpaid',price:1},client.token),false);
  await expect('empresa não move produto a loja alheia',write(product,{storeId:'s2-'+suffix},company.token,true),false);
  await expect('cliente cria sala com prestador',write(room,{participants:members},client.token));
  await expect('cliente envia mensagem',write(msg,{senderId:client.id,text:'Olá QA',read:false},client.token));
  await expect('prestador lê mensagem',request(base+msg,'GET',provider.token));
  await expect('terceiro não lê conversa',request(base+msg,'GET',other.token),false);
  await expect('admin não lê conversa sem participação',request(base+msg,'GET',admin.token),false);
  await expect('participante não inclui terceiro',write(room,{participants:[...members,other.id]},client.token,true),false);
  await expect('participante atualiza indicador próprio',write(room,{['typing_'+client.id]:true},client.token,true));
  await expect('participante não falsifica indicador alheio',write(room,{['typing_'+provider.id]:true},client.token,true),false);
  await expect('cliente cria pedido sem campo proibido',write(order,{clientId:client.id,providerId:provider.id,status:'pending',paymentStatus:'unpaid',payoutProcessed:false,price:100},client.token));
  await expect('cliente não altera pagamento',write(order,{paymentStatus:'paid'},client.token,true),false);
  await expect('terceiro não lê pedido',request(base+order,'GET',other.token),false);
  await expect('cliente cria agendamento',write(appt,{clientId:client.id,providerId:provider.id,status:'requested'},client.token));
  await expect('cliente não transfere agendamento',write(appt,{providerId:other.id},client.token,true),false);
  await expect('cliente não cancela diretamente; callable obrigatório',write(appt,{status:'cancelled'},client.token,true),false);
  await expect('pedido concluído fictício via seed admin',write(order,{status:'completed'},'owner',true));
  await expect('cliente não avalia prestador errado',write(review,{orderId:'o-'+suffix,clientId:client.id,providerId:other.id,stars:5},client.token),false);
  await expect('cliente avalia prestador correto',write(review,{orderId:'o-'+suffix,clientId:client.id,providerId:provider.id,stars:5},client.token));
  // Rodada de finalização comercial: empresa sem perda de dados, notificações, suporte, config e idempotência.
  await expect('empresa edita dados comerciais sem perder campos',write(co,{name:'Empresa QA Revisada',city:'Canaã dos Carajás'},company.token,true));
  await expect('empresa não pode autoativar ou verificar status',write(co,{verified:true,active:true},company.token,true),false);
  await expect('admin atualiza status da empresa sem perder nome/CNPJ',write(co,{verified:true,active:false},admin.token,true));
  const coCheck=await request(base+co,'GET',company.token);
  assert.equal(coCheck.status,200,'leitura pós-update empresa');
  const coJson=await coCheck.json();
  assert.equal(coJson.fields?.name?.stringValue,'Empresa QA Revisada','nome preservado após update de status');
  assert.equal(coJson.fields?.ownerId?.stringValue,company.id,'ownerId preservado após update de status');
  passed++; console.log('PASS integridade dos dados da empresa preservada após edição de status');
  const notif='notifications/n-'+suffix;
  await expect('cliente não forja notificação diretamente',write(notif,{userId:client.id,title:'Falsa',body:'x',read:false},client.token),false);
  await expect('notificação criada pelo backend (emulador)',write(notif,{userId:client.id,title:'Nova proposta',body:'Você recebeu orçamento',read:false},'owner'));
  await expect('titular lê própria notificação',request(base+notif,'GET',client.token));
  await expect('terceiro não lê notificação alheia',request(base+notif,'GET',other.token),false);
  await expect('titular marca notificação como lida',write(notif,{read:true},client.token,true));
  await expect('titular não adultera conteúdo da notificação',write(notif,{title:'Adulterado'},client.token,true),false);
  const ticket='support/tk-'+suffix;
  await expect('cliente abre chamado de suporte',write(ticket,{userId:client.id,subject:'Ajuda QA',message:'Teste suporte',status:'open'},client.token));
  await expect('cliente lê próprio chamado',request(base+ticket,'GET',client.token));
  await expect('terceiro não lê chamado alheio',request(base+ticket,'GET',other.token),false);
  await expect('admin atualiza chamado de suporte',write(ticket,{status:'resolved'},admin.token,true));
  await expect('config/ai negada para não-admin',request(base+'config/ai','GET',client.token),false);
  await expect('cliente não altera config/featureFlags',write('config/featureFlags',{pagamentos:true},client.token,true),false);
  await expect('admin grava config/featureFlags com ai360Central desligada',write('config/featureFlags',{explorar:true,pagamentos:false,ai360Central:false},admin.token,true));
  const idemOrder='orders/req_'+client.id+'_idem'+suffix;
  await expect('cliente cria solicitação com ID determinístico',write(idemOrder,{clientId:client.id,providerId:provider.id,status:'pending',paymentStatus:'unpaid',payoutProcessed:false,clientRequestId:'idem'+suffix,price:150},client.token));
  await expect('reenvio duplicado no mesmo ID determinístico não sobrescreve pedido',write(idemOrder,{clientId:client.id,providerId:provider.id,status:'pending',paymentStatus:'unpaid',payoutProcessed:false,price:999},client.token),false);
  console.log('Concluído:',passed,'verificações reais HTTP em projeto demo.');
}
if (require.main===module) run().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={safety};
