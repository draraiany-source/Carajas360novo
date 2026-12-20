'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createProviderDocuments,MAX_BYTES,image,hasDownloadToken}=require('./providerDocuments');
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR7sAAAAASUVORK5CYII=';
const payload={documentBase64:png,selfieBase64:png,certificates:['Curso QA']};
const decision={providerId:'seller',submissionId:'submission-1',decision:'approved'};
function fixture(){
  const docs=new Map([['providers/seller',{userId:'seller',verified:false,active:false,registrationVerified:false}]]);
  const objects=new Map(); let counter=0, broken='', retainToken=false;
  const clone=v=>structuredClone(v);
  const snap=(map,path)=>({exists:map.has(path),data:()=>clone(map.get(path))});
  const db={
    doc:path=>({path,get:async()=>snap(docs,path)}),
    async runTransaction(fn){
      const staged=new Map(docs);let wrote=false;
      const tx={
        async get(ref){assert.equal(wrote,false,'reads before writes');return snap(staged,ref.path)},
        set(ref,v,opts={}){wrote=true;staged.set(ref.path,opts.merge?{...staged.get(ref.path),...clone(v)}:clone(v));}
      };
      const result=await fn(tx);docs.clear();for(const [k,v] of staged)docs.set(k,v);return result;
    }
  };
  const bucket={file:path=>({
    async save(bytes,opts){
      if(path.includes(broken)&&broken)throw Error('simulated upload failure');
      assert.equal(opts.preconditionOpts.ifGenerationMatch,0);
      assert.equal(opts.metadata.cacheControl,'private, no-store');
      assert.equal(opts.metadata.metadata?.firebaseStorageDownloadTokens,'');
      if(objects.has(path))throw Error('existing file');
      objects.set(path,{bytes:Buffer.from(bytes),meta:{...opts.metadata,size:bytes.length,
        metadata:{firebaseStorageDownloadTokens:'fixture-token'}}});
    },
    async setMetadata(patch){
      assert.equal(patch.metadata.firebaseStorageDownloadTokens,'');
      if(!retainToken)delete objects.get(path).meta.metadata.firebaseStorageDownloadTokens;
    },
    async delete(){objects.delete(path);},
    async getMetadata(){if(!objects.has(path))throw Error('missing');return [objects.get(path).meta];}
  })};
  const api=createProviderDocuments({db,bucket,now:()=>12345,idFactory:()=> 'submission-'+ ++counter});
  return {docs,objects,api,breakUpload:()=>broken='/selfie.',retainToken:()=>retainToken=true};
}
const denied=(promise,code)=>assert.rejects(promise,e=>e.code===code);
test('submissão cria dois objetos sem token e mantém perfil público sem referências',async()=>{
  const f=fixture();let r=await f.api.submit('seller',payload);
  assert.deepEqual(r,{ok:true,submissionId:'submission-1',status:'pending'});
  assert.equal(f.objects.size,2);
  for(const v of f.objects.values())assert.deepEqual(v.bytes,Buffer.from(png,'base64'));
  const d=f.docs.get('providerDocuments/seller');
  assert.equal(d.files.document.path,'provider-private/seller/submission-1/document.png');
  assert.equal(d.files.selfie.path,'provider-private/seller/submission-1/selfie.png');
  assert.deepEqual(d.certificates,['Curso QA']);
  assert.ok(!JSON.stringify(d).includes('https://'));
  assert.ok(!('files' in f.docs.get('providers/seller')));
  assert.equal(f.docs.get('providers/seller').verified,false);
});
test('imagens ausentes, inválidas, base64 não canônico ou grandes são recusadas',async()=>{
  const f=fixture();
  for(const bad of ['', 'not base64',Buffer.from('text only text').toString('base64'),Buffer.alloc(MAX_BYTES+1).toString('base64'),png.slice(0,-1)])
    await denied(f.api.submit('seller',{...payload,selfieBase64:bad}),'invalid-argument');
  assert.equal(f.objects.size,0);
});
test('certificados inválidos são recusados',async()=>{
  const f=fixture();await denied(f.api.submit('seller',{...payload,certificates:[42]}),'invalid-argument');assert.equal(f.objects.size,0);
});
test('não aceita identidade sem perfil ou ID contendo caminho',async()=>{
  const f=fixture();await denied(f.api.submit('outsider',payload),'failed-precondition');
  await denied(f.api.submit('../seller',payload),'invalid-argument');assert.equal(f.objects.size,0);
});
test('falha no segundo upload limpa primeiro e não confirma envio',async()=>{
  const f=fixture();f.breakUpload();await assert.rejects(f.api.submit('seller',payload),/simulated upload/);
  assert.equal(f.objects.size,0);assert.ok(!f.docs.has('providerDocuments/seller'));
});
test('duplo envio pendente não substitui documento',async()=>{
  const f=fixture();await f.api.submit('seller',payload);await denied(f.api.submit('seller',payload),'failed-precondition');assert.equal(f.objects.size,2);
});
test('não administrador não pode aprovar',async()=>{
  const f=fixture();await f.api.submit('seller',payload);await denied(f.api.review('seller',false,decision),'permission-denied');
  assert.equal(f.docs.get('providers/seller').verified,false);
});
test('admin não aprova sem envio ou versão correta',async()=>{
  const f=fixture();await denied(f.api.review('admin',true,decision),'failed-precondition');
  await f.api.submit('seller',payload);await denied(f.api.review('admin',true,{...decision,submissionId:'wrong'}),'failed-precondition');
});
test('admin não aprova se arquivo faltar, tamanho divergir ou tiver token',async()=>{
  for(const invalid of ['missing','size','token']){
    const f=fixture();await f.api.submit('seller',payload);const k='provider-private/seller/submission-1/selfie.png';
    if(invalid==='missing')f.objects.delete(k);
    if(invalid==='size')f.objects.get(k).meta.size++;
    if(invalid==='token')f.objects.get(k).meta.metadata={firebaseStorageDownloadTokens:'fake'};
    await denied(f.api.review('admin',true,decision),'failed-precondition');
    assert.equal(f.docs.get('providers/seller').active,false);
  }
});
test('admin não aprova caminho de outro prestador',async()=>{
  const f=fixture();await f.api.submit('seller',payload);f.docs.get('providerDocuments/seller').files.selfie.path='provider-private/other/submission-1/selfie.png';
  await denied(f.api.review('admin',true,decision),'failed-precondition');
});
test('aprovação atualiza identidade e auditoria sem habilitar registro profissional',async()=>{
  const f=fixture();await f.api.submit('seller',payload);
  assert.deepEqual(await f.api.review('admin',true,decision),{ok:true,status:'approved'});
  const p=f.docs.get('providers/seller'),d=f.docs.get('providerDocuments/seller');
  assert.equal(p.active,true);assert.equal(p.verified,true);assert.equal(p.registrationVerified,false);
  assert.equal(d.reviewedBy,'admin');assert.equal(d.status,'approved');
  assert.equal(f.docs.get('providerDocuments/seller/submissions/submission-1').status,'approved');
  await denied(f.api.review('admin',true,decision),'failed-precondition');
  await denied(f.api.submit('seller',payload),'failed-precondition');
});
test('recusa exige motivo e permite novo envio sem alterar anterior até reanálise',async()=>{
  const f=fixture();await f.api.submit('seller',payload);
  await denied(f.api.review('admin',true,{...decision,decision:'rejected',reason:'não'}),'invalid-argument');
  await f.api.review('admin',true,{...decision,decision:'rejected',reason:'Documento ilegível'});
  assert.equal(f.docs.get('providerDocuments/seller').reason,'Documento ilegível');
  assert.equal(f.docs.get('providers/seller').active,false);
  const next=await f.api.submit('seller',payload);assert.equal(next.submissionId,'submission-2');
  await denied(f.api.review('admin',true,decision),'failed-precondition');
  assert.equal(f.objects.size,4);
  assert.equal(f.docs.get('providerDocuments/seller/submissions/submission-1').status,'rejected');
  assert.equal(f.docs.get('providerDocuments/seller/submissions/submission-2').status,'pending');
});

test('token gerado automaticamente é removido antes da referência privada',async()=>{
 const f=fixture();await f.api.submit('seller',payload);
 for(const item of f.objects.values())assert.equal(hasDownloadToken(item.meta),false);
});
test('token persistente bloqueia submissão e limpa objetos sem publicar referência',async()=>{
 const f=fixture();f.retainToken();
 await denied(f.api.submit('seller',payload),'failed-precondition');
 assert.equal(f.objects.size,0);assert.equal(f.docs.has('providerDocuments/seller'),false);
});
test('metadados distingem lista vazia de token efetivo e falham fechado',()=>{
 for(const m of [{},{downloadTokens:[]},{metadata:{firebaseStorageDownloadTokens:null}},{downloadTokens:''}])
  assert.equal(hasDownloadToken(m),false);
 for(const m of [{downloadTokens:['fixture']},{downloadTokens:'fixture'},{metadata:{firebaseStorageDownloadTokens:'fixture'}},{downloadTokens:{}}])
  assert.equal(hasDownloadToken(m),true);
});
