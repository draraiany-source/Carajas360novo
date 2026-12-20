'use strict';
const {randomUUID,createHash} = require('node:crypto');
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
const CHUNK_BYTES=480000;
const FORMAT='private-firestore-v1';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
function pending(snap){ return snap.exists && snap.data().status!=='rejected'; }
function base(uid,sid){return 'providerDocuments/'+uid+'/submissions/'+sid;}
function chunkPath(uid,sid,kind,i){return base(uid,sid)+'/privateDocumentChunks/'+kind+'_'+i;}
function createProviderDocuments({db,now,idFactory=randomUUID}) {
  async function load(uid,sid,kind,record,get) {
    const f=record?.files?.[kind];
    if(!['document','selfie'].includes(kind)||!f||f.storage!==FORMAT||
       !['jpg','png','webp'].some(ext=>f.path==='provider-private/'+uid+'/'+sid+'/'+kind+'.'+ext)||
       !Number.isInteger(f.size)||f.size<12||f.size>MAX_BYTES||
       f.chunks!==Math.ceil(f.size/CHUNK_BYTES)||! /^[a-f0-9]{64}$/.test(f.sha256))
      fail('failed-precondition','Arquivo legado ou inválido; exige revisão segura.');
    const parts=[];
    for(let i=0;i<f.chunks;i++){
      const snap=await get(db.doc(chunkPath(uid,sid,kind,i)));
      if(!snap.exists||!(snap.data().bytes instanceof Uint8Array))
        fail('failed-precondition','Fragmento não disponível.');
      const bytes=Buffer.from(snap.data().bytes);
      if(bytes.length!==Math.min(CHUNK_BYTES,f.size-i*CHUNK_BYTES))
        fail('failed-precondition','Tamanho do fragmento inválido.');
      parts.push(bytes);
    }
    const bytes=Buffer.concat(parts);
    if(digest(bytes)!==f.sha256||image(bytes.toString('base64')).type!==f.contentType)
      fail('failed-precondition','Integridade do arquivo inválida.');
    return bytes;
  }
  async function submit(uid,data) {
    uid=safeId(uid);
    const doc=image(data?.documentBase64), selfie=image(data?.selfieBase64), certificates=labels(data?.certificates);
    const profile=db.doc('providers/'+uid), privateRef=db.doc('providerDocuments/'+uid);
    const submissionId=safeId(idFactory()), history=db.doc(base(uid,submissionId));
    const files={}, chunks=[];
    for(const [kind,img] of Object.entries({document:doc,selfie})) {
      const count=Math.ceil(img.bytes.length/CHUNK_BYTES);
      files[kind]={path:'provider-private/'+uid+'/'+submissionId+'/'+kind+'.'+img.ext,
        contentType:img.type,size:img.bytes.length,storage:FORMAT,chunks:count,sha256:digest(img.bytes)};
      for(let i=0;i<count;i++)chunks.push([db.doc(chunkPath(uid,submissionId,kind,i)),
        {bytes:img.bytes.subarray(i*CHUNK_BYTES,(i+1)*CHUNK_BYTES)}]);
    }
    // Files and metadata are committed together. No object Storage URLs or orphan uploads.
    await db.runTransaction(async tx=>{
      const p=await tx.get(profile), prev=await tx.get(privateRef), h=await tx.get(history);
      if(!p.exists||p.data().userId!==uid) fail('failed-precondition','Crie seu perfil de prestador primeiro.');
      if(pending(prev)||h.exists) fail('failed-precondition','Já existe documentação em análise ou aprovada.');
      const record={userId:uid,submissionId,status:'pending',files,certificates,submittedAt:now()};
      for(const [ref,value] of chunks)tx.set(ref,value);
      tx.set(privateRef,record);
      tx.set(history,record);
      tx.set(profile,{verified:false,active:false,registrationVerified:false},{merge:true});
    });
    return {ok:true,submissionId,status:'pending'};
  }
  async function read(caller,authorized,data) {
    caller=safeId(caller);
    const uid=safeId(data?.providerId), sid=safeId(data?.submissionId), kind=data?.kind;
    if(caller!==uid&&!authorized) fail('permission-denied','Documento privado.');
    const snap=await db.doc(base(uid,sid)).get();
    if(!snap.exists)fail('failed-precondition','Envio não encontrado.');
    const bytes=await load(uid,sid,kind,snap.data(),ref=>ref.get());
    return {base64:bytes.toString('base64')};
  }
  async function review(adminUid,authorized,data) {
    if(!authorized) fail('permission-denied','Somente administrador pode analisar documentos.');
    adminUid=safeId(adminUid);
    const uid=safeId(data?.providerId), submissionId=safeId(data?.submissionId);
    const decision=data?.decision, reason=typeof data?.reason==='string'?data.reason.trim():'';
    if(!['approved','rejected'].includes(decision)||reason.length>500||
      (decision==='rejected'&&reason.length<5)) fail('invalid-argument','Decisão inválida ou motivo de recusa ausente.');
    const ref=db.doc('providerDocuments/'+uid), profile=db.doc('providers/'+uid);
    await db.runTransaction(async tx=>{
      const current=await tx.get(ref), p=await tx.get(profile);
      if(!p.exists||!current.exists||current.data().status!=='pending'||current.data().submissionId!==submissionId)
        fail('failed-precondition','Recarregue a análise: envio alterado.');
      if(decision==='approved'){
        const history=await tx.get(db.doc(base(uid,submissionId)));
        if(!history.exists)fail('failed-precondition','Histórico ausente.');
        for(const kind of ['document','selfie']){
          if(['path','size','contentType','storage','chunks','sha256'].some(k=>current.data().files?.[kind]?.[k]!==history.data().files?.[kind]?.[k]))
            fail('failed-precondition','Referência divergente.');
          await load(uid,submissionId,kind,history.data(),r=>tx.get(r));
        }
      }
      const result={status:decision,reviewedBy:adminUid,reviewedAt:now(),reason};
      tx.set(ref,result,{merge:true});
      tx.set(db.doc('providerDocuments/'+uid+'/submissions/'+submissionId),result,{merge:true});
      // Identity review does not certify any professional council registration.
      tx.set(profile,{verified:decision==='approved',active:decision==='approved',registrationVerified:false},{merge:true});
    });
    return {ok:true,status:decision};
  }
  return {submit,read,review};
}
module.exports={createProviderDocuments,DocumentError,MAX_BYTES,CHUNK_BYTES,image};
