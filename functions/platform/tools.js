'use strict';

const aiTools = require('../ai/tools');
const {randomUUID,createHash} = require('node:crypto');
const {isHealthCategory} = require('../ai/actions');
const lifecycle = require('./lifecycle');
const orderPolicy = require('../orderPolicy');
const marketplace = require('../marketplace');
const payments = require('../payments/adapter');
const whatsapp = require('../integrations/whatsapp');

const PHOTO_DISCLAIMER =
  'Análise preliminar automática. Não substitui avaliação presencial do profissional.';

function clip(value, max) {
  return String(value || '').trim().slice(0, max);
}

function ok(data, message) {
  return { ok: true, code: 'ok', message: message || 'Concluído.', data: data || {} };
}

function fail(code, message, data) {
  return { ok: false, code, message, data: data || {} };
}

function confirmed(data, ctx) {
  if (ctx.actor === 'model') return false;
  return data && data.confirmed === true;
}

function needConfirm(data, ctx) {
  if (confirmed(data, ctx)) return null;
  return fail(
    'failed-precondition',
    'Esta ação exige confirmação explícita. Nada foi gravado.',
  );
}

async function tx(db, fn) {
  if (typeof db.runTransaction === 'function') return db.runTransaction(fn);
  return fn(db);
}

async function touchOrder(ctx, orderId, patch, note) {
  const current = (await ctx.db.get(`orders/${orderId}`)) || {};
  const next = { ...patch, updatedAt: ctx.now().toISOString() };
  await ctx.db.set(`orders/${orderId}`, next, { merge: true });
  await ctx.db.add('orderEvents', {
    orderId,
    clientId: current.clientId || patch.clientId || null,
    providerId: patch.providerId || current.providerId || null,
    lifecycle: patch.lifecycle || current.lifecycle || null,
    note: clip(note, 180),
    uid: ctx.uid,
    at: ctx.now().toISOString(),
  });
}

async function ownOrder(ctx, orderId) {
  const order = await ctx.db.get(`orders/${clip(orderId, 80)}`);
  if (!order) return { error: fail('not-found', 'Pedido não encontrado.') };
  const provider = order.providerId === ctx.uid;
  const client = order.clientId === ctx.uid;
  if (!client && !provider && !ctx.isAdmin) {
    return { error: fail('permission-denied', 'Pedido de outro usuário.') };
  }
  return { order, role: ctx.isAdmin && !client && !provider ? 'admin' : (client ? 'client' : 'provider') };
}

async function buscarProfissionais(data, ctx) {
  const result = await aiTools.executeTool('search_professionals', {
    query: data.query,
    category: data.category,
    specialty: data.specialty,
    city: data.city || ctx.city,
    healthOnly: data.healthOnly === true,
  }, ctx);
  return ok(result, result.note || 'Busca concluída.');
}

async function consultarCategorias(data) {
  const catalogo = require('./catalogo');
  const query = clip(data && data.query, 200);
  return ok({
    categories: catalogo.publicCategories(),
    professions: catalogo.publicProfessions(),
    specialties: aiTools.SPECIALTIES,
    match: query ? catalogo.identify(query) : null,
  });
}

async function consultarPerfilProfissional(data, ctx) {
  const id = clip(data.providerId, 80);
  if (!id) return fail('invalid-argument', 'providerId obrigatório.');
  const provider = await ctx.db.get(`providers/${id}`);
  if (!provider || provider.active !== true) {
    return fail('not-found', 'Profissional não encontrado.');
  }
  const reviews = await ctx.db.query('reviews', (d) => d.providerId === id);
  return ok({
    provider: aiTools.publicProvider({ id, data: provider }),
    reviews: reviews.slice(0, 20).map((doc) => ({
      id: doc.id,
      stars: Number(doc.data.stars || 0),
      comment: clip(doc.data.comment, 400),
      createdAt: doc.data.createdAt || null,
    })),
  }, reviews.length ? 'Perfil e avaliações gravadas.' : 'Perfil sem avaliações gravadas.');
}

async function consultarDisponibilidade(data, ctx) {
  const result = await aiTools.executeTool('get_availability', data, ctx);
  return ok(result, result.note || 'Agenda consultada.');
}

async function analisarFotografias(data, ctx) {
  const note = clip(data.note, 500);
  if (!data.imageBase64 && !data.storagePath) {
    return fail('invalid-argument', 'Envie a foto para análise.');
  }
  const base = {
    disclaimer: PHOTO_DISCLAIMER,
    replacesOnSiteVisit: false,
  };
  if (typeof ctx.analyzePhoto !== 'function') {
    return fail('ia_indisponivel', 'Análise de foto indisponível neste ambiente. O pedido pode seguir sem ela.', base);
  }
  const insight = await ctx.analyzePhoto(data);
  if (!insight || insight.available === false) {
    return fail('ia_indisponivel', insight?.reason || 'Análise de foto indisponível.', base);
  }
  return ok({ ...base, insight }, PHOTO_DISCLAIMER);
}

async function criarRascunhoSolicitacao(data, ctx) {
  const category = clip(data.category, 40);
  const title = clip(data.title, 120);
  const description = clip(data.description, 2000);
  if (!category || !title || !description) {
    return fail('invalid-argument', 'Categoria, título e descrição são obrigatórios.');
  }
  const id = await ctx.db.add('serviceDrafts', {
    clientId: ctx.uid,
    category,
    title,
    description,
    address: clip(data.address, 200),
    city: clip(data.city || ctx.city, 80),
    providerId: clip(data.providerId, 80) || null,
    photoIds: Array.isArray(data.photoIds) ? data.photoIds.slice(0, 8) : [],
    status: 'rascunho',
    dataset: 'real',
    createdAt: ctx.now().toISOString(),
  });
  return ok({ draftId: id, status: 'rascunho' }, 'Rascunho salvo. Nenhum profissional foi avisado.');
}

async function confirmarSolicitacao(data, ctx) {
  const blocked=needConfirm(data,ctx); if(blocked)return blocked;
  const draftId=clip(data.draftId,80);
  if(!/^[A-Za-z0-9_-]+$/.test(draftId))return fail('invalid-argument','Rascunho inválido.');
  const orderId=randomUUID(),requestId=randomUUID(),eventId=randomUUID(),now=ctx.now().toISOString();
  return tx(ctx.db,async trx=>{
    const draft=await trx.get(`serviceDrafts/${draftId}`);
    if(!draft)return fail('not-found','Rascunho não encontrado.');
    if(draft.clientId!==ctx.uid)return fail('permission-denied','Rascunho de outro usuário.');
    if(draft.orderId&&draft.requestId)return ok({already:true,orderId:draft.orderId,requestId:draft.requestId},'Solicitação já confirmada.');
    if(draft.orderId||draft.requestId||draft.status!=='rascunho')return fail('failed-precondition','Rascunho inconsistente; revise antes de confirmar.');
    trx.set(`orders/${orderId}`,{clientId:ctx.uid,providerId:draft.providerId||null,category:draft.category,title:draft.title,
      description:draft.description,address:draft.address||'',city:draft.city||'',status:'pending',lifecycle:'criada',
      paymentStatus:'unpaid',payoutProcessed:false,payoutStatus:'none',source:'plataforma',dataset:'real',createdAt:now});
    trx.set(`resolveRequests/${requestId}`,{clientId:ctx.uid,clientName:clip(ctx.userName,80),description:draft.description,
      category:draft.category,city:draft.city||'',address:draft.address||'',title:draft.title,status:'open',lifecycle:'criada',
      proposalCount:0,source:'plataforma',orderId,sharedWith:[ctx.uid],createdAt:now});
    trx.set(`serviceDrafts/${draftId}`,{status:'confirmado',orderId,requestId,confirmedAt:now},{merge:true});
    trx.set(`orderEvents/${eventId}`,{orderId,clientId:ctx.uid,providerId:draft.providerId||null,
      lifecycle:'criada',note:'Solicitação confirmada pelo cliente',uid:ctx.uid,at:now});
    return ok({orderId,requestId},'Solicitação registrada. Nada foi cobrado.');
  });
}

async function enviarSolicitacao(data, ctx) {
  const blocked = needConfirm(data, ctx);
  if (blocked) return blocked;
  const requestId = clip(data.requestId, 80);
  const request = await ctx.db.get(`resolveRequests/${requestId}`);
  if (!request) return fail('not-found', 'Solicitação não encontrada.');
  if (request.clientId !== ctx.uid && !ctx.isAdmin) return fail('permission-denied', 'Solicitação de outro usuário.');
  if (request.sentAt) {
    return ok({ already: true, requestId, notified: request.notifiedProviderIds || [] }, 'Solicitação já enviada.');
  }
  const city = clip(request.city, 80).toLowerCase();
  const category = clip(request.category, 40).toLowerCase();
  const docs = await ctx.db.query('providers', (d) => d.active === true && d.verified === true);
  const matches = docs.filter((doc) => {
    const d = doc.data || {};
    const cats = (d.categories || []).map((c) => String(c).toLowerCase());
    if (category && !cats.includes(category)) return false;
    if (city && String(d.city || '').toLowerCase() !== city) return false;
    return true;
  }).slice(0, 15);
  const ids = matches.map((d) => d.id);
  for (const doc of matches) {
    const target = doc.data.userId || doc.id;
    if (ctx.notify) await ctx.notify(target, 'Nova solicitação', request.title || request.category, 'order');
  }
  await ctx.db.set(`resolveRequests/${requestId}`, {
    sentAt: ctx.now().toISOString(),
    notifiedProviderIds: ids,
    sharedWith: [request.clientId, ...ids],
    lifecycle: 'aguardando_orcamentos',
    status: 'open',
  }, { merge: true });
  if (request.orderId) {
    await touchOrder(ctx, request.orderId, {
      lifecycle: 'aguardando_orcamentos',
      status: lifecycle.legacyStatus('aguardando_orcamentos'),
    }, `Enviada a ${ids.length} profissional(is)`);
  }
  return ok({
    requestId,
    notified: ids,
    count: ids.length,
  }, ids.length
    ? 'Profissionais compatíveis foram avisados.'
    : 'Nenhum profissional compatível está cadastrado. A solicitação ficou aberta.');
}

async function consultarOrcamentos(data, ctx) {
  const requestId = clip(data.requestId, 80);
  const request = await ctx.db.get(`resolveRequests/${requestId}`);
  if (!request) return fail('not-found', 'Solicitação não encontrada.', { proposals: [] });
  const mine = request.clientId === ctx.uid;
  if (!mine && !ctx.isAdmin) return fail('permission-denied', 'Sem permissão.', { proposals: [] });
  const docs = await ctx.db.query('resolveProposals', (d) => d.requestId === requestId);
  return ok({ proposals: docs.map(publicProposal) }, 'Orçamentos gravados.');
}

function publicProposal(doc) {
  const d = doc.data || {};
  return {
    id: doc.id,
    requestId: d.requestId || null,
    providerId: d.providerId || null,
    providerName: clip(d.providerName, 80),
    verified: d.verified === true,
    rating: typeof d.rating === 'number' ? d.rating : null,
    totalReviews: Number(d.totalReviews || 0),
    labor: typeof d.labor === 'number' ? d.labor : null,
    materials: typeof d.materials === 'number' ? d.materials : null,
    total: typeof d.total === 'number' ? d.total : (typeof d.price === 'number' ? d.price : null),
    deadlineDays: d.deadlineDays || null,
    availability: clip(d.availability, 120) || null,
    paymentTerms: clip(d.paymentTerms, 200) || null,
    warranty: clip(d.warranty, 200) || null,
    validUntil: clip(d.validUntil, 20) || null,
    status: clip(d.status, 40),
    message: clip(d.message, 400),
  };
}

async function compararOrcamentos(data, ctx) {
  const listed = await consultarOrcamentos(data, ctx);
  if (!listed.ok) return listed;
  const rows = listed.data.proposals || [];
  return ok({
    rows,
    note: 'Comparação só com campos gravados. Campo ausente fica nulo. Não há recomendação inventada.',
  }, rows.length ? 'Comparação pronta.' : 'Ainda não há orçamentos para comparar.');
}

async function enviarOrcamento(data, ctx) {
  const requestId = clip(data.requestId, 80);
  const request = await ctx.db.get(`resolveRequests/${requestId}`);
  if (!request) return fail('not-found', 'Solicitação não encontrada.');
  const provider = await ctx.db.get(`providers/${ctx.uid}`);
  if (!provider || provider.active !== true) return fail('permission-denied', 'Apenas prestador ativo envia orçamento.');
  const total = Number(data.total);
  if (!(total > 0)) return fail('invalid-argument', 'Informe o total do orçamento.');
  const labor = data.labor == null ? null : Number(data.labor);
  const materials = data.materials == null ? null : Number(data.materials);
  if (labor != null && materials != null && Math.abs(labor + materials - total) > 0.05) {
    return fail('invalid-argument', 'Mão de obra e materiais não fecham com o total.');
  }
  const id = await ctx.db.add('resolveProposals', {
    requestId,
    providerId: ctx.uid,
    providerName: clip(provider.name, 80),
    verified: provider.verified === true,
    rating: typeof provider.rating === 'number' ? provider.rating : null,
    totalReviews: Number(provider.totalReviews || 0),
    labor,
    materials,
    total,
    price: total,
    deadlineDays: clip(data.deadlineDays, 40) || null,
    availability: clip(data.availability, 120) || null,
    paymentTerms: clip(data.paymentTerms, 200) || null,
    warranty: clip(data.warranty, 200) || null,
    validUntil: clip(data.validUntil, 20) || null,
    message: clip(data.message, 800),
    status: 'sent',
    createdAt: ctx.now().toISOString(),
  });
  const nextLife = request.lifecycle === 'aceito' ? request.lifecycle : 'orcamentos_recebidos';
  await ctx.db.set(`resolveRequests/${requestId}`, {
    lifecycle: nextLife,
    proposalCount: Number(request.proposalCount || 0) + 1,
  }, { merge: true });
  if (request.orderId) {
    await touchOrder(ctx, request.orderId, {
      lifecycle: nextLife,
      status: lifecycle.legacyStatus(nextLife),
    }, 'Orçamento recebido');
  }
  if (ctx.notify) await ctx.notify(request.clientId, 'Novo orçamento', provider.name || 'Profissional', 'quote');
  return ok({ proposalId: id }, 'Orçamento enviado. O cliente ainda não contratou.');
}

async function aceitarOrcamento(data, ctx) {
  const blocked = needConfirm(data, ctx);
  if (blocked) return blocked;
  const proposalId = clip(data.proposalId, 80);
  const requestId = clip(data.requestId, 80);
  try {
    const result = await tx(ctx.db, async (trx) => {
      const proposal = await trx.get(`resolveProposals/${proposalId}`);
      const request = await trx.get(`resolveRequests/${requestId}`);
      if (!proposal || !request) return fail('not-found', 'Proposta ou solicitação não encontrada.');
      if (request.clientId !== ctx.uid && !ctx.isAdmin) return fail('permission-denied', 'Sem permissão.');
      if (proposal.requestId !== requestId) return fail('invalid-argument', 'Proposta não pertence à solicitação.');
      if (request.chosenProposalId && request.chosenProposalId !== proposalId) {
        return fail('already-exists', 'Esta solicitação já tem uma proposta aceita. Nada foi alterado.');
      }
      if (request.chosenProposalId === proposalId) {
        return ok({ already: true, proposalId, orderId: request.orderId || null }, 'Proposta já aceita.');
      }
      const provider = await trx.get(`providers/${proposal.providerId || 'missing'}`);
      const order = request.orderId ? await trx.get(`orders/${request.orderId}`) : null;
      const total = Number(proposal.total ?? proposal.price);
      if (request.status !== 'open' || proposal.status !== 'sent' || !Number.isFinite(total) || total <= 0 ||
          !provider || provider.active !== true || provider.verified !== true ||
          (request.orderId && (!order || order.clientId !== request.clientId ||
            order.status !== 'pending' || order.paymentStatus !== 'unpaid'))) {
        return fail('failed-precondition', 'Proposta ou pedido indisponível para contratação.');
      }
      trx.set(`resolveProposals/${proposalId}`, { status: 'accepted', acceptedAt: ctx.now().toISOString() }, { merge: true });
      trx.set(`resolveRequests/${requestId}`, {
        status: 'accepted',
        lifecycle: 'aceito',
        chosenProposalId: proposalId,
      }, { merge: true });
      if (request.orderId) {
        trx.set(`orders/${request.orderId}`, {
          providerId: proposal.providerId,
          price: total,
          status: 'accepted',
          lifecycle: 'aceito',
          paymentStatus: 'unpaid',
          acceptedAt: ctx.now().toISOString(),
        }, { merge: true });
      }
      return ok({
        proposalId,
        orderId: request.orderId || null,
        providerId: proposal.providerId,
        total: proposal.total || proposal.price || null,
        paymentStatus: 'unpaid',
      }, 'Proposta aceita. Nenhum pagamento foi criado.');
    });
    return result;
  } catch (e) {
    return fail('internal', 'Não foi possível aceitar o orçamento.');
  }
}

async function consultarAgenda(data, ctx) {
  const docs = await ctx.db.query('appointments', (d) =>
    d.clientId === ctx.uid || d.providerId === ctx.uid || ctx.isAdmin);
  const date = clip(data.date, 20);
  const items = docs
    .map((d) => ({ id: d.id, ...d.data }))
    .filter((d) => !date || d.date === date)
    .slice(0, 40);
  return ok({ appointments: items });
}

// Horários Carajás/Pará: UTC-03:00. Não normalizar datas inexistentes.
function validSlot(date,time,now) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return false;
  const epoch=Date.parse(date+'T'+time+':00-03:00');
  return Number.isFinite(epoch) && epoch>now.getTime() &&
    new Date(epoch-3*60*60*1000).toISOString().slice(0,16)===date+'T'+time;
}
function slotKey(providerId,date,time) {
  return `${providerId}_${date}_${time}`.replace(/[^\w\-]+/g,'_');
}
function scheduleActor(current,ctx) {
  return current.clientId===ctx.uid || current.providerId===ctx.uid || ctx.isAdmin;
}
function terminalAppointment(current) {
  return ['cancelled','completed','rejected','no_show'].includes(current.status);
}
async function confirmarAgendamento(data, ctx) {
  const blocked=needConfirm(data,ctx); if(blocked)return blocked;
  const providerId=clip(data.providerId,80),date=clip(data.date,20),time=clip(data.time,8);
  const now=ctx.now();
  if(!/^[A-Za-z0-9_-]+$/.test(providerId)||!validSlot(date,time,now)||providerId===ctx.uid)
    return fail('invalid-argument','Informe profissional, data e horário futuro válidos.');
  const category=clip(data.category,40),specialty=clip(data.specialty,40),orderId=clip(data.orderId,80);
  if(orderId && !/^[A-Za-z0-9_-]+$/.test(orderId))return fail('invalid-argument','Pedido inválido.');
  const slotId=slotKey(providerId,date,time), newId=randomUUID();
  const result=await tx(ctx.db,async trx=>{
    const provider=await trx.get(`providers/${providerId}`);
    const lock=await trx.get(`scheduleLocks/${slotId}`);
    const order=orderId?await trx.get(`orders/${orderId}`):null;
    if(!provider||provider.active!==true||provider.verified!==true)
      return fail('failed-precondition','Profissional indisponível para agendamento.');
    if((isHealthCategory(category,specialty)||isHealthCategory(order?.category,order?.specialty)||
      (provider.categories||[]).some(c=>isHealthCategory(c,'')))&&provider.registrationVerified!==true)
      return fail('failed-precondition','Registro profissional de saúde ainda não verificado.');
    if(orderId&&(!order||order.clientId!==ctx.uid||order.providerId!==providerId||
       !['accepted'].includes(order.status)||!['aceito','aguardando_confirmacao','agendado'].includes(order.lifecycle||'aceito')))
      return fail('permission-denied','Pedido não autorizado para este agendamento.');
    if(lock?.status==='held'){
      const existing=lock.appointmentId?await trx.get(`appointments/${lock.appointmentId}`):null;
      if(lock.clientId===ctx.uid&&existing&&!terminalAppointment(existing)&&
          existing.providerId===providerId&&(existing.orderId||'')===orderId)
        return ok({already:true,appointmentId:lock.appointmentId,date,time},'Horário já reservado.');
      return fail('failed-precondition','Esse horário acabou de ser ocupado. Escolha outro.');
    }
    if(order?.appointmentId) return fail('failed-precondition','Pedido já tem horário. Use reagendamento.');
    trx.set(`appointments/${newId}`,{
      clientId:ctx.uid,providerId,providerName:clip(provider.name,80),category,specialty: specialty||null,
      date,time,address:clip(data.address,200),homeVisit:data.homeVisit===true,orderId:orderId||null,
      status:'scheduled',source:'plataforma',createdAt:now.toISOString(),slotId
    });
    trx.set(`scheduleLocks/${slotId}`,{status:'held',clientId:ctx.uid,providerId,date,time,appointmentId:newId});
    if(orderId) trx.set(`orders/${orderId}`,{
      lifecycle:'agendado',status:'accepted',scheduleDate:date,scheduleTime:time,
      appointmentId:newId,updatedAt:now.toISOString()
    },{merge:true});
    return ok({appointmentId:newId,date,time},'Horário reservado. Nada foi cobrado.');
  });
  if(result.ok&&!result.data.already&&ctx.notify){
    try { await ctx.notify(providerId,'Agendamento',`${date} às ${time}`,'agenda'); } catch(_){}
  }
  return result;
}

async function reagendarServico(data,ctx) {
  const blocked=needConfirm(data,ctx); if(blocked)return blocked;
  const id=clip(data.appointmentId,80),date=clip(data.date,20),time=clip(data.time,8),now=ctx.now();
  if(!id||id.includes('/')||!validSlot(date,time,now))return fail('invalid-argument','Data ou horário inválido.');
  return tx(ctx.db,async trx=>{
    const current=await trx.get(`appointments/${id}`);
    if(!current)return fail('not-found','Agendamento não encontrado.');
    if(!scheduleActor(current,ctx))return fail('permission-denied','Sem permissão.');
    if(terminalAppointment(current)||!current.providerId||current.status!=='scheduled')
      return fail('failed-precondition','Só agendamento confirmado pode ser remarcado.');
    const oldId=current.slotId||slotKey(current.providerId,current.date,current.time);
    const newId=slotKey(current.providerId,date,time);
    const old=await trx.get(`scheduleLocks/${oldId}`);
    const next=oldId===newId?old:await trx.get(`scheduleLocks/${newId}`);
    const order=current.orderId?await trx.get(`orders/${current.orderId}`):null;
    if(current.orderId&&(!order||order.clientId!==current.clientId||order.providerId!==current.providerId||order.status!=='accepted'||order.appointmentId!==id))
      return fail('failed-precondition','Vínculo do pedido exige revisão.');
    if(next?.status==='held'&&next.appointmentId!==id)return fail('failed-precondition','O novo horário está ocupado.');
    if(oldId===newId && old?.status==='held' && old.appointmentId===id)
      return ok({already:true,appointmentId:id,date,time},'Horário já reservado.');
    if(old?.status==='held'&&old.appointmentId===id&&oldId!==newId)
      trx.set(`scheduleLocks/${oldId}`,{status:'released',releasedAt:now.toISOString()},{merge:true});
    trx.set(`scheduleLocks/${newId}`,{status:'held',clientId:current.clientId,providerId:current.providerId,appointmentId:id,date,time});
    trx.set(`appointments/${id}`,{date,time,slotId:newId,status:'scheduled',rescheduledAt:now.toISOString(),reminderSentAt:null},{merge:true});
    if(current.orderId)trx.set(`orders/${current.orderId}`,{scheduleDate:date,scheduleTime:time,updatedAt:now.toISOString()},{merge:true});
    return ok({appointmentId:id,date,time},'Horário atualizado.');
  });
}
async function cancelarAgendamento(data,ctx) {
  const blocked=needConfirm(data,ctx); if(blocked)return blocked;
  const id=clip(data.appointmentId,80),now=ctx.now();
  if(!id||id.includes('/'))return fail('invalid-argument','Agendamento inválido.');
  return tx(ctx.db,async trx=>{
    const current=await trx.get(`appointments/${id}`);
    if(!current)return fail('not-found','Agendamento não encontrado.');
    if(!scheduleActor(current,ctx))return fail('permission-denied','Sem permissão.');
    if(current.status==='cancelled')return ok({already:true,appointmentId:id},'Agendamento já cancelado.');
    if(terminalAppointment(current))return fail('failed-precondition','Agendamento encerrado.');
    const key=current.slotId||(current.providerId&&current.date&&current.time?slotKey(current.providerId,current.date,current.time):null);
    const lock=key?await trx.get(`scheduleLocks/${key}`):null;
    const order=current.orderId?await trx.get(`orders/${current.orderId}`):null;
    if(current.orderId&&(!order||order.clientId!==current.clientId||order.providerId!==current.providerId||order.status!=='accepted'||order.appointmentId!==id))
      return fail('failed-precondition','Vínculo do pedido exige revisão.');
    if(lock?.status==='held'&&lock.appointmentId===id)
      trx.set(`scheduleLocks/${key}`,{status:'released',releasedAt:now.toISOString()},{merge:true});
    trx.set(`appointments/${id}`,{status:'cancelled',cancelledAt:now.toISOString()},{merge:true});
    if(current.orderId)trx.set(`orders/${current.orderId}`,{lifecycle:'aguardando_confirmacao',appointmentId:null,scheduleDate:null,scheduleTime:null,updatedAt:now.toISOString()},{merge:true});
    return ok({appointmentId:id},'Agendamento cancelado. Nenhum pagamento foi alterado.');
  });
}

async function consultarPedido(data, ctx) {
  const found = await ownOrder(ctx, data.orderId);
  if (found.error) return found.error;
  const events = await ctx.db.query('orderEvents', (d) => d.orderId === clip(data.orderId, 80));
  return ok({
    order: {
      id: clip(data.orderId, 80),
      title: found.order.title || null,
      category: found.order.category || null,
      status: found.order.status || null,
      lifecycle: found.order.lifecycle || null,
      paymentStatus: found.order.paymentStatus || 'unpaid',
      price: typeof found.order.price === 'number' ? found.order.price : null,
      providerId: found.order.providerId || null,
      clientId: found.order.clientId || null,
    },
    events: events.map((d) => ({ at: d.data.at, lifecycle: d.data.lifecycle, note: d.data.note, uid: d.data.uid })),
  });
}

async function acompanharPedido(data, ctx) {
  return consultarPedido(data, ctx);
}

async function consultarPagamento(data, ctx) {
  const found = await ownOrder(ctx, data.orderId);
  if (found.error) return found.error;
  const orderId = clip(data.orderId, 80);
  const paymentsDocs = await ctx.db.query('payments', (d) => d.orderId === orderId && (d.userId === ctx.uid || ctx.isAdmin || found.role === 'provider'));
  const intents = await ctx.db.query('paymentIntents', (d) => d.orderId === orderId && d.userId === found.order.clientId);
  const gateway = payments.describe({
    PAYMENT_PROVIDER: ctx.paymentProvider,
    PAYMENTS_ENABLED: ctx.paymentsEnabled,
    MERCADOPAGO_ACCESS_TOKEN: ctx.gatewayConfigured ? 'presente' : '',
    ASAAS_API_KEY: '',
    PAGARME_API_KEY: '',
  });
  return ok({
    paymentStatus: found.order.paymentStatus || 'unpaid',
    payments: paymentsDocs.map((d) => ({
      id: d.id,
      status: d.data.status || null,
      method: d.data.method || null,
      amount: d.data.amount || null,
    })),
    intents: intents.map((d) => ({ id: d.id, status: d.data.status, approved: false })),
    gateway,
    approved: false,
  }, gateway.message);
}

async function consultarHistorico(data, ctx) {
  const docs = await ctx.db.query('orders', (d) => d.clientId === ctx.uid || d.providerId === ctx.uid);
  return ok({
    orders: docs.slice(0, 40).map((d) => ({
      id: d.id,
      title: d.data.title || null,
      lifecycle: d.data.lifecycle || null,
      status: d.data.status || null,
      paymentStatus: d.data.paymentStatus || null,
      createdAt: d.data.createdAt || null,
    })),
  });
}

async function solicitarCancelamento(data, ctx) {
  const blocked = needConfirm(data, ctx);
  if (blocked) return blocked;
  const found = await ownOrder(ctx, data.orderId);
  if (found.error) return found.error;
  if(found.order.type==='marketplace') {
    try { const result=await marketplace.service(ctx.db,()=>ctx.now().toISOString()).action(ctx.uid,{orderId:clip(data.orderId,80),action:'cancel',reason:data.reason},ctx.isAdmin);
      return ok(result,'Pedido cancelado. Estoque liberado; nada foi cobrado.');
    } catch(e) {if(e instanceof marketplace.MarketError)return fail(e.code,e.message);throw e;}
  }
  const from = found.order.lifecycle || 'criada';
  if (from === 'cancelado' || from === 'avaliado' || from === 'concluido') {
    return fail('failed-precondition', 'Este pedido não pode mais ser cancelado por aqui.');
  }
  if (!lifecycle.canMove(from, 'cancelado') && from !== 'criada') {
    return fail('failed-precondition', 'Transição de cancelamento não permitida.');
  }
  const paid = found.order.paymentStatus === 'paid';
  await touchOrder(ctx, clip(data.orderId, 80), {
    lifecycle: 'cancelado',
    status: 'cancelled',
    cancelReason: clip(data.reason, 200) || 'Cancelado pela pessoa usuária',
    refundRequested: paid,
  }, paid ? 'Cancelado com pedido de reembolso' : 'Cancelado');
  return ok({
    orderId: clip(data.orderId, 80),
    lifecycle: 'cancelado',
    refundRequested: paid,
    refunded: false,
  }, paid
    ? 'Cancelamento registrado. O reembolso depende do gateway e não foi marcado como concluído.'
    : 'Cancelamento registrado. Não havia pagamento aprovado.');
}

async function abrirChamadoSuporte(data, ctx) {
  const message = clip(data.message, 2000);
  if (!message) return fail('invalid-argument', 'Descreva o chamado.');
  const id = await ctx.db.add('support', {
    userId: ctx.uid,
    subject: clip(data.subject, 120) || 'Suporte',
    message,
    orderId: clip(data.orderId, 80) || null,
    status: 'open',
    source: 'plataforma',
    createdAt: ctx.now().toISOString(),
  });
  return ok({ ticketId: id }, 'Chamado aberto.');
}

async function consultarPlanos(data, ctx) {
  const plans = ctx.plans || (await ctx.db.get('config/aiPlans')) || {};
  return ok({ plans: plans.plans || plans });
}

async function cadastrarAvaliacao(data,ctx) {
  const orderId=clip(data.orderId,80),stars=Number(data.stars),now=ctx.now().toISOString();
  if(!/^[A-Za-z0-9_-]+$/.test(orderId)||!Number.isInteger(stars)||stars<1||stars>5)
    return fail('invalid-argument','Pedido e nota inteira de 1 a 5 são obrigatórios.');
  const id=orderId+'_'+ctx.uid;
  return tx(ctx.db,async trx=>{
    const order=await trx.get(`orders/${orderId}`),existing=await trx.get(`reviews/${id}`);
    if(!order)return fail('not-found','Pedido não encontrado.');
    if(order.clientId!==ctx.uid)return fail('permission-denied','Só o cliente avalia este pedido.');
    if(order.status!=='completed'||!order.providerId)return fail('failed-precondition','A avaliação exige pedido concluído.');
    if(existing||order.reviewed)return ok({already:true,reviewId:existing?id:null},'Avaliação já registrada.');
    trx.set(`reviews/${id}`,{orderId,clientId:ctx.uid,providerId:order.providerId,stars,comment:clip(data.comment,800),createdAt:now});
    trx.set(`orders/${orderId}`,{lifecycle:'avaliado',reviewed:true,updatedAt:now},{merge:true});
    return ok({reviewId:id},'Avaliação gravada.');
  });
}

async function atualizarStatusPedido(data, ctx) {
  const blocked = needConfirm(data, ctx);
  if (blocked) return blocked;
  const to = clip(data.lifecycle, 40);
  if (to === 'avaliado') return fail('failed-precondition','Registre uma avaliação para encerrar o pedido.');
  if (!lifecycle.STATES.includes(to)) return fail('invalid-argument', 'Estado desconhecido.');
  const found = await ownOrder(ctx, data.orderId);
  if (found.error) return found.error;
  if(found.order.type==='marketplace')return fail('failed-precondition','Use as ações próprias do pedido de marketplace.');
  const from = found.order.lifecycle || 'criada';
  if (from === to) return ok({ already: true, lifecycle: to }, 'O pedido já está neste estado.');
  if (!lifecycle.canMove(from, to)) return fail('failed-precondition', 'Transição de status inválida.');
  if (!lifecycle.actorMay(to, found.role)) return fail('permission-denied', 'Seu perfil não pode fazer esta mudança.');
  if (to === 'concluido') {
    const payment=found.order.transactionId?await ctx.db.get(`payments/${found.order.transactionId}`):null;
    const proof=payment&&payment.userId===found.order.clientId&&orderPolicy.canPayout({
      status:'completed',paymentStatus:found.order.paymentStatus,payoutProcessed:false,
      providerId:found.order.providerId,price:found.order.price,orderId:clip(data.orderId,80),
      paymentOrderId:payment.orderId,gatewayStatus:payment.status,paidAmount:payment.amount
    });
    if(!proof?.ok)return fail('failed-precondition','Não é possível concluir sem pagamento confirmado.');
    // Repasse é operação distinta; este fluxo não dispara gateway.
  }
  await touchOrder(ctx, clip(data.orderId, 80), {
    lifecycle: to,
    status: lifecycle.legacyStatus(to),
  }, `Status ${to}`);
  return ok({ orderId: clip(data.orderId, 80), lifecycle: to, paymentStatus: found.order.paymentStatus || 'unpaid' });
}

async function iniciarCobranca(data,ctx) {
  const blocked=needConfirm(data,ctx);if(blocked)return blocked;
  const method=clip(data.method,20),orderId=clip(data.orderId,80);
  if(!payments.METHODS.includes(method)||!/^[A-Za-z0-9_-]+$/.test(orderId))
    return fail('invalid-argument','Pedido ou método inválido.');
  // Same order + client + method always references one local intent.
  const id=createHash('sha256').update(JSON.stringify([ctx.uid,orderId,method])).digest('hex');
  const charge=payments.startCharge({
    PAYMENT_PROVIDER:ctx.paymentProvider||'mercadopago',PAYMENTS_ENABLED:ctx.paymentsEnabled===true,
    MERCADOPAGO_ACCESS_TOKEN:ctx.gatewayConfigured?'presente':''
  },{method,orderId});
  return tx(ctx.db,async trx=>{
    const order=await trx.get(`orders/${orderId}`),previous=await trx.get(`paymentIntents/${id}`);
    if(!order)return fail('not-found','Pedido não encontrado.');
    if(order.clientId!==ctx.uid)return fail('permission-denied','Só o cliente inicia cobrança.');
    if(order.type==='marketplace'||!['accepted','inProgress'].includes(order.status)||order.paymentStatus==='paid'||
       !Number.isFinite(Number(order.price))||Number(order.price)<=0)
      return fail('failed-precondition','Pedido não disponível para cobrança.');
    if(previous)return ok({already:true,intentId:id,approved:false,status:previous.status},'Intenção já registrada. Nada foi cobrado.');
    const status=charge.code==='aguardando_credenciais'?'aguardando_credenciais':'aguardando_gateway';
    trx.set(`paymentIntents/${id}`,{userId:ctx.uid,orderId,method,idempotencyKey:id,status,
      approved:false,amount:Number(order.price),createdAt:ctx.now().toISOString()});
    return {ok:false,code:charge.code,message:charge.message,data:{intentId:id,approved:false,status,method,orderId}};
  });
}

async function atualizarFeatureFlags(data, ctx) {
  if (!ctx.isAdmin) return fail('permission-denied', 'Apenas admin altera módulos.');
  const flags = data.flags && typeof data.flags === 'object' ? data.flags : null;
  if (!flags) return fail('invalid-argument', 'flags obrigatório.');
  const allowed = ['explorar', 'tia', 'orcamentos', 'agenda', 'pagamentos', 'whatsapp', 'saude', 'chat', 'ai360Central'];
  const next = {};
  for (const key of allowed) {
    if (typeof flags[key] === 'boolean') next[key] = flags[key];
  }
  await ctx.db.set('config/featureFlags', next, { merge: true });
  return ok({ flags: next }, 'Módulos atualizados.');
}

async function consultarIntegracaoWhatsApp(data, ctx) {
  return ok(whatsapp.describe({
    WHATSAPP_TOKEN: ctx.whatsappConfigured ? 'presente' : '',
    WHATSAPP_PHONE_ID: ctx.whatsappConfigured ? 'presente' : '',
  }));
}

async function excluirMinhaConta(data, ctx) {
  const blocked = needConfirm(data, ctx);
  if (blocked) return blocked;
  const nowIso = ctx.now().toISOString();
  const conversations = await ctx.db.query('aiConversations', (d) => d.userId === ctx.uid);
  for (const doc of conversations) await ctx.db.delete(`aiConversations/${doc.id}`);
  const drafts = await ctx.db.query('serviceDrafts', (d) => d.clientId === ctx.uid);
  for (const doc of drafts) await ctx.db.delete(`serviceDrafts/${doc.id}`);
  const favorites = await ctx.db.query('favorites', (d) => d.userId === ctx.uid);
  for (const doc of favorites) await ctx.db.delete(`favorites/${doc.id}`);
  const notifications = await ctx.db.query('notifications', (d) => d.userId === ctx.uid);
  for (const doc of notifications) await ctx.db.delete(`notifications/${doc.id}`);

  await ctx.db.set(`users/${ctx.uid}`, {
    name: 'Conta excluída (LGPD)',
    email: '',
    phone: '',
    cpf: '',
    photoUrl: null,
    fcmToken: null,
    deletionRequestedAt: nowIso,
    anonymizedAt: nowIso,
    status: 'deleted_lgpd',
  }, { merge: true });

  const provider = await ctx.db.get(`providers/${ctx.uid}`);
  let providerDeactivated = false;
  if (provider) {
    await ctx.db.set(`providers/${ctx.uid}`, {
      active: false,
      bio: '',
      phone: '',
      photoUrl: null,
      status: 'deleted_lgpd',
      anonymizedAt: nowIso,
    }, { merge: true });
    providerDeactivated = true;
  }

  let authDeleted = false;
  if (typeof ctx.deleteAuthUser === 'function') {
    await ctx.deleteAuthUser(ctx.uid);
    authDeleted = true;
  }

  return ok({
    conversations: conversations.length,
    drafts: drafts.length,
    favorites: favorites.length,
    notifications: notifications.length,
    anonymized: true,
    providerDeactivated,
    authDeleted,
    financialRecordsKept: true,
  }, authDeleted
    ? 'Conta excluída e dados pessoais anonimizados conforme LGPD. Pedidos e pagamentos permanecem pelo prazo legal.'
    : 'Pedido de exclusão registrado e dados pessoais anonimizados. Pedidos e pagamentos permanecem pelo prazo legal.');
}

const TOOLS = {
  buscarProfissionais,
  consultarCategorias,
  consultarPerfilProfissional,
  consultarDisponibilidade,
  analisarFotografias,
  criarRascunhoSolicitacao,
  confirmarSolicitacao,
  enviarSolicitacao,
  consultarOrcamentos,
  compararOrcamentos,
  enviarOrcamento,
  aceitarOrcamento,
  consultarAgenda,
  confirmarAgendamento,
  reagendarServico,
  cancelarAgendamento,
  consultarPedido,
  acompanharPedido,
  consultarPagamento,
  consultarHistorico,
  solicitarCancelamento,
  abrirChamadoSuporte,
  consultarPlanos,
  cadastrarAvaliacao,
  atualizarStatusPedido,
  iniciarCobranca,
  atualizarFeatureFlags,
  consultarIntegracaoWhatsApp,
  excluirMinhaConta,
};

const TOOL_NAMES = Object.keys(TOOLS);

async function run(name, data, ctx) {
  if (!ctx || !ctx.uid) return fail('unauthenticated', 'Login obrigatório.');
  if (ctx.enforceRateLimit) {
    try {
      await ctx.enforceRateLimit(ctx.uid, `tool_${name}`, 40, 60 * 1000);
    } catch (_) {
      return fail('resource-exhausted', 'Muitas tentativas. Aguarde um pouco.');
    }
  }
  const fn = TOOLS[name];
  let result;
  if (!fn) result = fail('invalid-argument', 'Ferramenta desconhecida.');
  else {
    try {
      result = await fn(data || {}, ctx);
    } catch (_) {
      result = fail('internal', 'Não foi possível concluir. Tente de novo.');
    }
  }
  if (ctx.db && typeof ctx.db.add === 'function') {
    try {
      await ctx.db.add('platformAudit', {
        uid: ctx.uid,
        tool: name,
        ok: result.ok === true,
        code: result.code,
        at: (ctx.now ? ctx.now() : new Date()).toISOString(),
      });
    } catch (_) {}
  }
  return result;
}

function hasTool(name) {
  return Boolean(TOOLS[name]);
}

module.exports = {
  TOOLS,
  TOOL_NAMES,
  run,
  hasTool,
  PHOTO_DISCLAIMER,
};

