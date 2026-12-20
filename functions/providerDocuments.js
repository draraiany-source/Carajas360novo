'use strict';
const {randomUUID} = require('node:crypto');
const MAX_BYTES = 2500000;
class DocumentError extends Error {
  constructor(code,message) { super(message); this.code=code; }
}
function fail(code,message){ throw new DocumentError(code,message); }
function image(input) {
  if(typeof input !== 'string' || input.length > Math.ceil(MAX_BYTES/3)*4 ||
     !/^[A-Za-z0-9+/]+={0,2}$/.test(input) || input.length % 4 !== 0)
    fail('invalid-argument','Imagem inválida ou maior que 2,5 MB.');
  const bytes=Buffer.from(input,'base64');
  if(bytes.length<12 || bytes.length>MAX_BYTES || bytes.toString('base64')!==input)
    fail('invalid-argument','Imagem inválida ou maior que 2,5 MB.');
  let type,ext;
  if(bytes[0]===0xff && bytes[1]===0xd8 && bytes[2]===0xff &&
    bytes[bytes.length-2]===0xff && bytes[bytes.length-1]===0xd9) {type='image/jpeg';ext='jpg';}
  else if(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) {type='image/png';ext='png';}
  else if(bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP') {type='image/webp';ext='webp';}
  else fail('invalid-argument','Envie uma imagem JPEG, PNG ou WebP.');
  return {bytes,type,ext};
}
function safeId(value) {
  if(typeof value!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(value)) fail('invalid-argument','Identificador inválido.');
  return value;
}
function labels(input) {
  if(input==null) return [];
  if(!Array.isArray(input)||input.length>20||input.some(x=>typeof x!=='string'||!x.trim()||x.length>160))
    fail('invalid-argument','Lista de certificados inválida.');
  return input.map(x=>x.trim());
}
function hasDownloadToken(meta) {
  return [meta?.downloadTokens,meta?.metadata?.firebaseStorageDownloadTokens].some(v=>{
    if(v==null||v==='')return false;
    if(Array.isArray(v))return v.some(x=>x!=null&&x!=='');
    return true;
  });
}
function pending(snap){ return snap.exists && snap.data().status!=='rejected'; }
function createProviderDocuments({db,bucket,now,idFactory=randomUUID}) {
  async function submit(uid,data) {
    uid=safeId(uid);
    const doc=image(data?.documentBase64), selfie=image(data?.selfieBase64), certificates=labels(data?.certificates);
    const profile=db.doc('providers/'+uid), privateRef=db.doc('providerDocuments/'+uid);
    const existing=await profile.get(), previous=await privateRef.get();
    if(!existing.exists || existing.data().userId!==uid) fail('failed-precondition','Crie seu perfil de prestador primeiro.');
    if(pending(previous)) fail('failed-precondition','Já existe documentação em análise ou aprovada.');
    const submissionId=safeId(idFactory());
    const prefix='provider-private/'+uid+'/'+submissionId+'/';
    const uploaded=[];
    const files={};
    try {
      for(const [kind,img] of Object.entries({document:doc,selfie})) {
        const path=prefix+kind+'.'+img.ext, file=bucket.file(path);
        await file.save(img.bytes,{resumable:false,validation:'crc32c',
          preconditionOpts:{ifGenerationMatch:0},
          metadata:{contentType:img.type,cacheControl:'private, no-store',
            metadata:{firebaseStorageDownloadTokens:''}}});
        uploaded.push(file);
        // Firebase pode gerar token automaticamente. Remova explicitamente
        // metadata de download e comprove privacidade antes de gravar referência.
        await file.setMetadata({metadata:{firebaseStorageDownloadTokens:''}});
        const [meta]=await file.getMetadata();
        if(hasDownloadToken(meta))
          fail('failed-precondition','Arquivo não pôde ser armazenado sem token público.');
        files[kind]={path,contentType:img.type,size:img.bytes.length};
      }
    } catch(e) {
      await Promise.allSettled(uploaded.map(f=>f.delete({ignoreNotFound:true})));
      throw e;
    }
    // Never delete uploaded files after an ambiguous transaction outcome.
    // Concurrent submissions cannot replace pending/approved records; orphan cleanup is separate.
    await db.runTransaction(async tx=>{
      const p=await tx.get(profile), prev=await tx.get(privateRef);
      if(!p.exists||p.data().userId!==uid||pending(prev)) fail('failed-precondition','Perfil ou envio já alterado.');
      const record={userId:uid,submissionId,status:'pending',files,certificates,submittedAt:now()};
      tx.set(privateRef,record);
      tx.set(db.doc('providerDocuments/'+uid+'/submissions/'+submissionId),record);
      tx.set(profile,{verified:false,active:false,registrationVerified:false},{merge:true});
    });
    return {ok:true,submissionId,status:'pending'};
  }
  async function review(adminUid,authorized,data) {
    if(!authorized) fail('permission-denied','Somente administrador pode analisar documentos.');
    adminUid=safeId(adminUid);
    const uid=safeId(data?.providerId), submissionId=safeId(data?.submissionId);
    const decision=data?.decision, reason=typeof data?.reason==='string'?data.reason.trim():'';
    if(!['approved','rejected'].includes(decision)||reason.length>500||
      (decision==='rejected'&&reason.length<5)) fail('invalid-argument','Decisão inválida ou motivo de recusa ausente.');
    const ref=db.doc('providerDocuments/'+uid), profile=db.doc('providers/'+uid);
    const before=await ref.get();
    if(!before.exists||before.data().status!=='pending'||before.data().submissionId!==submissionId)
      fail('failed-precondition','Envio pendente não encontrado ou já alterado.');
    if(decision==='approved') {
      const prefix='provider-private/'+uid+'/'+submissionId+'/';
      for(const kind of ['document','selfie']) {
        const f=before.data().files?.[kind];
        if(!f||typeof f.path!=='string'||!['jpg','png','webp'].some(ext=>f.path===prefix+kind+'.'+ext))
          fail('failed-precondition','Documento ausente ou inválido.');
        let meta;
        try { [meta]=await bucket.file(f.path).getMetadata(); }
        catch(_) { fail('failed-precondition','Arquivo não disponível para análise.'); }
        if(Number(meta.size)!==f.size||Number(meta.size)>MAX_BYTES||
           meta.contentType!==f.contentType||hasDownloadToken(meta))
          fail('failed-precondition','Arquivo inválido ou não privado.');
      }
    }
    await db.runTransaction(async tx=>{
      const current=await tx.get(ref), p=await tx.get(profile);
      if(!p.exists||!current.exists||current.data().status!=='pending'||current.data().submissionId!==submissionId)
        fail('failed-precondition','Recarregue a análise: envio alterado.');
      const result={status:decision,reviewedBy:adminUid,reviewedAt:now(),reason};
      tx.set(ref,result,{merge:true});
      tx.set(db.doc('providerDocuments/'+uid+'/submissions/'+submissionId),result,{merge:true});
      // Identity review does not certify any professional council registration.
      tx.set(profile,{verified:decision==='approved',active:decision==='approved',registrationVerified:false},{merge:true});
    });
    return {ok:true,status:decision};
  }
  return {submit,review};
}
module.exports={createProviderDocuments,DocumentError,MAX_BYTES,image,hasDownloadToken};
