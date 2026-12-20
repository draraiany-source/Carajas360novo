'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createProviderDocuments,MAX_BYTES,CHUNK_BYTES,image}=require('./providerDocuments');
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR7sAAAAASUVORK5CYII=';
const payload={documentBase64:png,selfieBase64:png,certificates:['Curso QA']};
const decision={providerId:'seller',submissionId:'submission-1',decision:'approved'};
function fixture(){
  const docs=new Map([['providers/seller',{userId:'seller',verified:false,active:false,registrationVerified:false}]]);
  let counter=0, broken=false;
  const clone=v=>structuredClone(v);
  const snap=(map,path)=>({exists:map.has(path),data:()=>clone(map.get(path))});
  const db={
    doc:path=>({path,get:async()=>snap(docs,path)}),
    async runTransaction(fn){
      const staged=new Map(docs);let wrote=false;
      const tx={
        async get(ref){assert.equal(wrote,false,'reads before writes');return snap(staged,ref.path)},
        set(ref,v,opts={}){wrote=true;if(broken&&ref.path.includes('/privateDocumentChunks/selfie_'))throw Error('simulated upload failure');staged.set(ref.path,opts.merge?{...staged.get(ref.path),...clone(v)}:clone(v));}
      };
      const result=await fn(tx);docs.clear();for(const [k,v] of staged)docs.set(k,v);return result;
    }
  };
  const api=createProviderDocuments({db,now:()=>12345,idFactory:()=> 'submission-'+ ++counter});
  const objects={get size(){return [...docs.keys()].filter(k=>k.includes('/privateDocumentChunks/')).length;}};
  return {docs,objects,api,breakUpload:()=>broken=true};

}
const denied=(promise,code)=>assert.rejects(promise,e=>e.code===code);
test('submissão cria dois fragmentos privados e mantém perfil público sem referências',async()=>{
  const f=fixture();let r=await f.api.submit('seller',payload);
  assert.deepEqual(r,{ok:true,submissionId:'submission-1',status:'pending'});
  assert.equal(f.objects.size,2);
  for(const [k,v] of f.docs)if(k.includes('/privateDocumentChunks/'))assert.deepEqual(Buffer.from(v.bytes),Buffer.from(png,'base64'));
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
test('admin não aprova fragmento ausente, tamanho alterado ou conteúdo alterado',async()=>{
  for(const invalid of ['missing','size','hash']){
    const f=fixture();await f.api.submit('seller',payload);
    const k='providerDocuments/seller/submissions/submission-1/privateDocumentChunks/selfie_0';
    if(invalid==='missing')f.docs.delete(k);
    if(invalid==='size')f.docs.get(k).bytes=new Uint8Array(12);
    if(invalid==='hash')f.docs.get(k).bytes[10]^=1;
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

test('leitura autenticada somente pelo titular ou administrador',async()=>{
 const f=fixture();await f.api.submit('seller',payload);
 const input={providerId:'seller',submissionId:'submission-1',kind:'document'};
 await denied(f.api.read('other',false,input),'permission-denied');
 assert.deepEqual(await f.api.read('seller',false,input),{base64:png});
 assert.deepEqual(await f.api.read('admin',true,input),{base64:png});
 await denied(f.api.read('seller',false,{...input,kind:'../selfie'}),'failed-precondition');
});
test('imagem maior que um fragmento é remontada com integridade',async()=>{
 const bytes=Buffer.alloc(CHUNK_BYTES+25);Buffer.from(png,'base64').copy(bytes);
 const f=fixture(), encoded=bytes.toString('base64');
 await f.api.submit('seller',{...payload,documentBase64:encoded});
 assert.equal(f.objects.size,3);
 assert.deepEqual(await f.api.read('seller',false,{providerId:'seller',submissionId:'submission-1',kind:'document'}),{base64:encoded});
});
test('registro legado sem formato seguro não é lido nem aprovado',async()=>{
 const f=fixture();await f.api.submit('seller',payload);
 const cur=f.docs.get('providerDocuments/seller'),history=f.docs.get('providerDocuments/seller/submissions/submission-1');
 delete cur.files.document.storage;delete history.files.document.storage;
 await denied(f.api.read('seller',false,{providerId:'seller',submissionId:'submission-1',kind:'document'}),'failed-precondition');
 await denied(f.api.review('admin',true,decision),'failed-precondition');
 assert.equal(cur.status,'pending');
});
