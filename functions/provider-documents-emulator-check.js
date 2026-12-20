'use strict';
// Exercita os quatro emuladores reais, somente dados fictícios e loopback.
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const PROJECT='demo-carajas360';
const DB='http://127.0.0.1:8080/v1/projects/'+PROJECT+'/databases/(default)/documents/';
const AUTH='http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key';
const FN='http://127.0.0.1:5001/'+PROJECT+'/us-central1/';
const STORAGE='http://127.0.0.1:9199/v0/b/'+PROJECT+'.appspot.com/o/';
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR7sAAAAASUVORK5CYII=';
const payload={documentBase64:png,selfieBase64:png,certificates:['Curso fictício QA']};
function safety(env){
 for(const [k,v] of Object.entries({RUN_PROVIDER_DOCS_QA:'1',APP_ENV:'local',GCLOUD_PROJECT:PROJECT,
  GOOGLE_CLOUD_PROJECT:PROJECT,FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9099',
  FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080',FIREBASE_STORAGE_EMULATOR_HOST:'127.0.0.1:9199',
  PAYMENTS_ENABLED:'false',AI_ENABLED:'false',PUSH_ENABLED:'false'})) assert.equal(env[k],v,'Ambiente recusado: '+k);
 for(const k of ['FIREBASE_CONFIG','FIREBASE_TOKEN','GOOGLE_APPLICATION_CREDENTIALS','MERCADOPAGO_ACCESS_TOKEN','OPENAI_API_KEY','GEMINI_API_KEY'])
   assert.ok(!env[k],'Credencial/configuração recusada: '+k);
}
let count=0;
const pass=label=>console.log('PASS_DOCS '+ (++count)+' '+label);
async function request(url,{method='GET',token,storage=false,data}={}){
 assert.match(url,/^http:\/\/127\.0\.0\.1:(8080|9099|5001|9199)\//);
 const r=await fetch(url,{method,redirect:'error',signal:AbortSignal.timeout(45000),
  headers:{...(data!==undefined?{'Content-Type':'application/json'}:{}),...(token?{Authorization:(storage?'Firebase ':'Bearer ')+token}:{})},
  ...(data!==undefined?{body:JSON.stringify(data)}:{})});
 const bytes=Buffer.from(await r.arrayBuffer());
 let json;try{json=JSON.parse(bytes.toString('utf8'))}catch{}
 return {status:r.status,json,bytes};
}
function ok(r,label){assert.equal(r.status,200,label+' HTTP '+r.status+' '+JSON.stringify(r.json?.error||'').slice(0,250));return r.json;}
function denied(r,label){assert.ok([401,403].includes(r.status),label+' HTTP '+r.status);}
function value(x){if(typeof x==='boolean')return {booleanValue:x};if(typeof x==='number')return {integerValue:String(x)};return {stringValue:x};}
async function account(role,suffix){
 const u=ok(await request(AUTH,{method:'POST',data:{email:role+'-'+suffix+'@example.test',password:'QA-only-123!',returnSecureToken:true}}),'Auth');
 assert.ok(u.idToken&&u.localId);return {uid:u.localId,token:u.idToken};
}
async function seed(path,fields){ok(await request(DB+path,{method:'PATCH',token:'owner',data:{fields:Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,value(v)]))}}),'Fixture');}
async function doc(path,account){return ok(await request(DB+path,{token:account?.token}),'Firestore '+path).fields;}
async function call(name,account,data,error){
 const r=await request(FN+name,{method:'POST',token:account?.token,data:{data}});
 if(error){assert.equal(r.json?.error?.status,error,name+' HTTP '+r.status+' '+JSON.stringify(r.json).slice(0,250));return;}
 return ok(r,name).result;
}
function storageUrl(path,media=false){return STORAGE+encodeURIComponent(path)+(media?'?alt=media':'');}
async function workflow(){
 safety(process.env);
 const suffix=randomUUID().slice(0,8);
 const [provider,outsider,admin]=await Promise.all(['provider','outsider','admin'].map(r=>account(r,suffix)));
 await seed('users/'+provider.uid,{type:'provider',name:'Prestador QA',xp:50});
 await seed('users/'+outsider.uid,{type:'client',name:'Cliente QA',xp:50});
 await seed('users/'+admin.uid,{type:'admin',name:'Admin QA',xp:50});
 await seed('providers/'+provider.uid,{userId:provider.uid,name:'Prestador QA',verified:false,active:false,registrationVerified:false});
 pass('três contas e perfil fictício isolados');
 await call('submitProviderDocuments',null,payload,'UNAUTHENTICATED');
 await call('submitProviderDocuments',outsider,payload,'FAILED_PRECONDITION');
 pass('anônimo e usuário sem perfil não enviam documentos');
 const first=await call('submitProviderDocuments',provider,payload);
 assert.equal(first.status,'pending');assert.ok(first.submissionId);
 const path='provider-private/'+provider.uid+'/'+first.submissionId+'/document.png';
 const selfie='provider-private/'+provider.uid+'/'+first.submissionId+'/selfie.png';
 const report=await doc('providerDocuments/'+provider.uid,provider);
 assert.equal(report.status.stringValue,'pending');
 assert.equal(report.files.mapValue.fields.document.mapValue.fields.path.stringValue,path);
 pass('envio autenticado grava registro privado e dois arquivos');
 const profile=await doc('providers/'+provider.uid,null);
 assert.equal(profile.verified.booleanValue,false);
 for(const field of ['files','documentUrl','selfieUrl','documents','certificates','submissionId'])assert.ok(!(field in profile),'Campo privado exposto: '+field);
 pass('perfil público não contém referências privadas');
 const privateDoc='providerDocuments/'+provider.uid;
 for(const a of [null,outsider]){
  denied(await request(DB+privateDoc,{token:a?.token}),'Firestore privado');
  for(const f of [path,selfie]){
   denied(await request(storageUrl(f,true),{storage:true,token:a?.token}),'Storage privado');
   denied(await request(storageUrl(f),{storage:true,token:a?.token}),'Metadados privados');
  }
 }
 pass('anônimo e terceiro não acessam registro, arquivos nem metadados');
 for(const a of [provider,admin]){
  const privateRecord=await doc(privateDoc,a);assert.equal(privateRecord.submissionId.stringValue,first.submissionId);
  for(const f of [path,selfie]){
   const response=await request(storageUrl(f,true),{storage:true,token:a.token});
   assert.equal(response.status,200);assert.deepEqual(response.bytes,Buffer.from(png,'base64'));
   const meta=ok(await request(storageUrl(f),{storage:true,token:a.token}),'Metadata');
   assert.equal(meta.contentType,'image/png');
   assert.equal(meta.cacheControl,'private, no-store');
   const {hasDownloadToken}=require('./providerDocuments');
   // Teste adversarial: se a API Firebase emitir um token, tente usá-lo
   // anonimamente. Não imprima token nem URL, somente o status da resposta.
   const candidates=[meta.downloadTokens,meta.metadata?.firebaseStorageDownloadTokens]
     .flatMap(v=>Array.isArray(v)?v:typeof v==='string'?v.split(','):[])
     .map(v=>String(v).trim()).filter(Boolean);
   for(const token of new Set(candidates)){
    const bypass=await request(storageUrl(f,true)+'&token='+encodeURIComponent(token),{storage:true});
    assert.ok([401,403].includes(bypass.status),
      'Falha de privacidade: token permite acesso anônimo (HTTP '+bypass.status+')');
   }
   // Metadado com token ainda bloqueia homologação, mesmo se o emulador o negar.
   assert.equal(hasDownloadToken(meta),false,
    'Token público indevido; formato='+typeof meta.downloadTokens+
    '; lista='+ (Array.isArray(meta.downloadTokens)?meta.downloadTokens.length:'n/a')+
    '; metadata='+Boolean(meta.metadata?.firebaseStorageDownloadTokens));
  }
 }
 pass('prestador e admin leem bytes idênticos e metadados privados sem token');
 const review={providerId:provider.uid,submissionId:first.submissionId,decision:'approved'};
 await call('reviewProviderDocuments',outsider,review,'PERMISSION_DENIED');
 await call('reviewProviderDocuments',provider,review,'PERMISSION_DENIED');
 pass('somente administrador pode aprovar');
 assert.equal((await call('reviewProviderDocuments',admin,{...review,decision:'rejected',reason:'Reenviar imagem QA'})).status,'rejected');
 assert.equal((await doc(privateDoc,provider)).status.stringValue,'rejected');
 pass('recusa exige análise e preserva histórico');
 const second=await call('submitProviderDocuments',provider,payload);
 assert.notEqual(second.submissionId,first.submissionId);
 const historical=await doc(privateDoc+'/submissions/'+first.submissionId,admin);
 assert.equal(historical.status.stringValue,'rejected');
 await call('reviewProviderDocuments',admin,review,'FAILED_PRECONDITION');
 pass('reenvio versionado e revisão antiga bloqueada');
 assert.equal((await call('reviewProviderDocuments',admin,{...review,submissionId:second.submissionId})).status,'approved');
 const finalProfile=await doc('providers/'+provider.uid,null);
 assert.equal(finalProfile.verified.booleanValue,true);
 assert.equal(finalProfile.registrationVerified.booleanValue,false);
 assert.equal((await doc(privateDoc,provider)).status.stringValue,'approved');
 pass('aprovação de identidade não habilita registro profissional');
 console.log('CONCLUÍDO: '+count+' verificações integradas de documentos privados.');
}
module.exports={safety};
if(require.main===module)workflow().catch(e=>{console.error('FAIL_DOCS:',e.message);process.exitCode=1;});
