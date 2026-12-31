const test = require('node:test');
const assert = require('node:assert/strict');
const { memoryDb } = require('../ai/firestore');
const { run } = require('./tools');
const { canMove, legacyStatus } = require('./lifecycle');

function ctx(db, extra = {}) {
  const notes = [];
  return {
    db,
    uid: 'u1',
    isAdmin: false,
    city: 'Canaã dos Carajás',
    userName: 'Ana',
    now: () => new Date('2026-11-26T12:00:00Z'),
    notify: async (userId, title) => notes.push({ userId, title }),
    notes,
    paymentsEnabled: false,
    gatewayConfigured: false,
    actor: 'user',
    ...extra,
  };
}

function seed() {
  return memoryDb({
    'users/u1': { name: 'Ana', city: 'Canaã dos Carajás', type: 'client' },
    'users/p1': { name: 'Bruno', type: 'provider' },
    'providers/p1': {
      name: 'Bruno Reformas',
      userId: 'p1',
      categories: ['pedreiro'],
      city: 'Canaã dos Carajás',
      active: true,
      verified: true,
      rating: 4.8,
      totalReviews: 12,
    },
    'providers/p2': {
      name: 'Inativo',
      categories: ['pedreiro'],
      city: 'Canaã dos Carajás',
      active: false,
      verified: true,
    },
  });
}

test('consultarCategorias usa o catálogo e reconhece ar-condicionado', async () => {
  const result = await run('consultarCategorias', {
    query: 'consertar meu ar-condicionado',
  }, ctx(seed()));
  assert.equal(result.ok, true);
  assert.equal(result.data.match.id, 'ar_condicionado');
  assert.equal(result.data.match.kind, 'profissao');
  assert.equal(result.data.match.categoryId, 'maquinas-e-equipamentos');
  const pedreiro = result.data.professions.find((item) => item.id === 'pedreiro');
  assert.equal(pedreiro.categoryId, 'construcao-e-reforma');
  const maquinas = result.data.categories.find((item) => item.id === 'maquinas-e-equipamentos');
  assert.equal(maquinas.pendingArt, false);
  assert.equal(maquinas.asset, 'maquinas_equipamentos');
  const verTodas = result.data.categories.find((item) => item.id === 'ver-todas');
  assert.equal(verTodas.pendingArt, true);
});

test('ferramenta exige login', async () => {
  const result = await run('consultarCategorias', {}, { db: seed() });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'unauthenticated');
});

test('busca não inventa profissional inativo', async () => {
  const db = seed();
  const result = await run('buscarProfissionais', { category: 'pedreiro' }, ctx(db));
  assert.equal(result.ok, true);
  assert.equal(result.data.count, 1);
  assert.equal(result.data.providers[0].name, 'Bruno Reformas');
});

test('rascunho não avisa profissional e confirmação sem toque não grava', async () => {
  const db = seed();
  const c = ctx(db);
  const draft = await run('criarRascunhoSolicitacao', {
    category: 'pedreiro',
    title: 'Reforma do banheiro',
    description: 'Trocar piso e bancada.',
    address: 'Rua A, 10',
  }, c);
  assert.equal(draft.ok, true);
  assert.equal(c.notes.length, 0);
  const denied = await run('confirmarSolicitacao', { draftId: draft.data.draftId }, c);
  assert.equal(denied.ok, false);
  assert.equal((await db.query('orders', () => true)).length, 0);
  const confirmed = await run('confirmarSolicitacao', {
    draftId: draft.data.draftId,
    confirmed: true,
  }, c);
  assert.equal(confirmed.ok, true);
  const order = await db.get(`orders/${confirmed.data.orderId}`);
  assert.equal(order.paymentStatus, 'unpaid');
  assert.equal(order.lifecycle, 'criada');
});

test('envio é idempotente e só notifica compatíveis', async () => {
  const db = seed();
  const c = ctx(db);
  const draft = await run('criarRascunhoSolicitacao', {
    category: 'pedreiro',
    title: 'Reforma do banheiro',
    description: 'Trocar piso.',
    city: 'Canaã dos Carajás',
  }, c);
  const confirmed = await run('confirmarSolicitacao', {
    draftId: draft.data.draftId,
    confirmed: true,
  }, c);
  const sent = await run('enviarSolicitacao', {
    requestId: confirmed.data.requestId,
    confirmed: true,
  }, c);
  assert.equal(sent.ok, true);
  assert.deepEqual(sent.data.notified, ['p1']);
  const again = await run('enviarSolicitacao', {
    requestId: confirmed.data.requestId,
    confirmed: true,
  }, c);
  assert.equal(again.data.already, true);
  assert.equal(c.notes.filter((n) => n.userId === 'p1').length, 1);
});

test('aceite não cobra e impede contratação duplicada', async () => {
  const db = seed();
  const c = ctx(db);
  await db.set('resolveRequests/r1', {
    clientId: 'u1',
    orderId: 'o1',
    status: 'open',
    lifecycle: 'orcamentos_recebidos',
  });
  await db.set('orders/o1', {
    clientId: 'u1',
    status: 'pending',
    lifecycle: 'orcamentos_recebidos',
    paymentStatus: 'unpaid',
  });
  await db.set('resolveProposals/a', {
    requestId: 'r1', providerId: 'p1', total: 800, price: 800, status: 'sent',
  });
  await db.set('resolveProposals/b', {
    requestId: 'r1', providerId: 'p9', total: 900, price: 900, status: 'sent',
  });
  const providerCtx = ctx(db, { uid: 'p1' });
  const first = await run('aceitarOrcamento', {
    requestId: 'r1', proposalId: 'a', confirmed: true,
  }, c);
  assert.equal(first.ok, true);
  assert.equal(first.data.paymentStatus, 'unpaid');
  const order = await db.get('orders/o1');
  assert.equal(order.providerId, 'p1');
  assert.equal(order.price, 800);
  assert.equal(order.paymentStatus, 'unpaid');
  assert.equal(order.status, 'accepted');
  const second = await run('aceitarOrcamento', {
    requestId: 'r1', proposalId: 'b', confirmed: true,
  }, c);
  assert.equal(second.ok, false);
  assert.equal(second.code, 'already-exists');
  assert.equal((await db.get('orders/o1')).providerId, 'p1');
  void providerCtx;
});

test('modelo não consegue confirmar agendamento', async () => {
  const db = seed();
  const result = await run('confirmarAgendamento', {
    providerId: 'p1', date: '2026-12-01', time: '09:00', confirmed: true,
  }, ctx(db, { actor: 'model' }));
  assert.equal(result.ok, false);
  assert.equal((await db.query('appointments', () => true)).length, 0);
});

test('horário ocupado não é duplicado', async () => {
  const db = seed();
  const c = ctx(db);
  const first = await run('confirmarAgendamento', {
    providerId: 'p1', date: '2026-12-01', time: '09:00', confirmed: true,
  }, c);
  assert.equal(first.ok, true);
  const other = await run('confirmarAgendamento', {
    providerId: 'p1', date: '2026-12-01', time: '09:00', confirmed: true,
  }, ctx(db, { uid: 'u2' }));
  assert.equal(other.ok, false);
  assert.match(other.message, /ocupado/);
});

test('conclusão sem pagamento é recusada e avaliação exige conclusão', async () => {
  const db = seed();
  await db.set('orders/o1', {
    clientId: 'u1', providerId: 'p1', status: 'inProgress',
    lifecycle: 'aguardando_confirmacao_conclusao', paymentStatus: 'unpaid',
  });
  const c = ctx(db);
  const done = await run('atualizarStatusPedido', {
    orderId: 'o1', lifecycle: 'concluido', confirmed: true,
  }, c);
  assert.equal(done.ok, false);
  assert.match(done.message, /pagamento/);
  const review = await run('cadastrarAvaliacao', { orderId: 'o1', stars: 5, confirmed: true }, c);
  assert.equal(review.ok, false);
});

test('cobrança sem credencial não aprova pagamento', async () => {
  const db = seed();
  await db.set('orders/o1', {
    clientId: 'u1', status: 'accepted', lifecycle: 'aceito', paymentStatus: 'unpaid', price: 100,
  });
  const result = await run('iniciarCobranca', {
    orderId: 'o1', method: 'pix', confirmed: true, idempotencyKey: 'k1',
  }, ctx(db));
  assert.equal(result.ok, false);
  assert.equal(result.code, 'aguardando_credenciais');
  assert.equal(result.data.approved, false);
  const order = await db.get('orders/o1');
  assert.equal(order.paymentStatus, 'unpaid');
  const again = await run('iniciarCobranca', {
    orderId: 'o1', method: 'pix', confirmed: true, idempotencyKey: 'k1',
  }, ctx(db));
  assert.equal(again.data.already, true);
  assert.equal((await db.query('paymentIntents', () => true)).length, 1);
});

test('pedido de outro usuário é negado', async () => {
  const db = seed();
  await db.set('orders/o1', { clientId: 'outra', status: 'pending', lifecycle: 'criada' });
  const result = await run('consultarPedido', { orderId: 'o1' }, ctx(db));
  assert.equal(result.code, 'permission-denied');
});

test('máquina de estados bloqueia salto inválido', () => {
  assert.equal(canMove('criada', 'concluido'), false);
  assert.equal(canMove('em_execucao', 'aguardando_confirmacao_conclusao'), true);
  assert.equal(legacyStatus('agendado'), 'accepted');
  assert.equal(legacyStatus('concluido'), 'completed');
});

test('whatsapp e suporte não inventam envio', async () => {
  const db = seed();
  const w = await run('consultarIntegracaoWhatsApp', {}, ctx(db));
  assert.equal(w.data.status, 'aguardando_credenciais');
  assert.equal(w.data.sends, false);
  const ticket = await run('abrirChamadoSuporte', { message: 'Preciso de ajuda no pedido.' }, ctx(db));
  assert.equal(ticket.ok, true);
});


test('duas confirmações simultâneas criam um pedido e uma solicitação',async()=>{
  const db=seed(),c=ctx(db);
  const d=await run('criarRascunhoSolicitacao',{category:'pedreiro',title:'QA',description:'QA'},c);
  const data={draftId:d.data.draftId,confirmed:true};
  const [a,b]=await Promise.all([run('confirmarSolicitacao',data,c),run('confirmarSolicitacao',data,c)]);
  assert.ok(a.ok&&b.ok);assert.equal(a.data.orderId,b.data.orderId);
  assert.equal((await db.query('orders',()=>true)).length,1);
  assert.equal((await db.query('resolveRequests',()=>true)).length,1);
});
const slot={providerId:'p1',date:'2026-12-01',time:'09:00',confirmed:true};
test('concorrência de clientes para o mesmo horário: uma reserva, sem órfãos',async()=>{
  const db=seed();const [a,b]=await Promise.all([
    run('confirmarAgendamento',slot,ctx(db)),
    run('confirmarAgendamento',slot,ctx(db,{uid:'u2'}))
  ]);
  assert.equal([a,b].filter(r=>r.ok).length,1);
  assert.equal((await db.query('appointments',()=>true)).length,1);
  assert.equal((await db.query('scheduleLocks',()=>true)).length,1);
});
test('repetição pelo mesmo cliente devolve a reserva existente e só notifica uma vez',async()=>{
  const db=seed(),c=ctx(db);const [a,b]=await Promise.all([
    run('confirmarAgendamento',slot,c),run('confirmarAgendamento',slot,c)]);
  assert.equal(a.data.appointmentId,b.data.appointmentId);
  assert.equal(c.notes.length,1);
});
test('datas impossíveis, passadas, horas inválidas e autoagendamento são recusados',async()=>{
  const db=seed();for(const overrides of [{date:'2026-02-30'},{date:'2026-11-01'},{time:'25:00'},{providerId:'u1'}])
    assert.equal((await run('confirmarAgendamento',{...slot,...overrides},ctx(db))).ok,false);
  assert.equal((await db.query('appointments',()=>true)).length,0);
});
test('saúde exige registro profissional verificado mesmo quando prestador está ativo',async()=>{
  const db=seed();const r=await run('confirmarAgendamento',{...slot,category:'medico'},ctx(db));
  assert.equal(r.ok,false);assert.match(r.message,/registro profissional/i);
});
test('pedido de outro cliente não pode receber horário nem ser alterado',async()=>{
  const db=seed();await db.set('orders/foreign',{clientId:'u2',providerId:'p1',status:'accepted',lifecycle:'aceito',paymentStatus:'unpaid'});
  const r=await run('confirmarAgendamento',{...slot,orderId:'foreign'},ctx(db));
  assert.equal(r.ok,false);assert.equal((await db.get('orders/foreign')).lifecycle,'aceito');
  assert.equal((await db.query('appointments',()=>true)).length,0);
});
test('um pedido só tem uma reserva; remarcação atualiza pedido e libera horário anterior',async()=>{
  const db=seed(),c=ctx(db);
  await db.set('orders/one',{clientId:'u1',providerId:'p1',status:'accepted',lifecycle:'aceito',paymentStatus:'unpaid'});
  const a=await run('confirmarAgendamento',{...slot,orderId:'one'},c);
  assert.ok(a.ok);
  assert.equal((await run('confirmarAgendamento',{...slot,orderId:'one',time:'10:00'},c)).ok,false);
  const re=await run('reagendarServico',{appointmentId:a.data.appointmentId,date:slot.date,time:'10:00',confirmed:true},c);
  assert.ok(re.ok);assert.equal((await db.get('orders/one')).scheduleTime,'10:00');
  assert.equal((await db.get('scheduleLocks/p1_2026-12-01_09_00')).status,'released');
  assert.ok((await run('confirmarAgendamento',slot,ctx(db,{uid:'u2'}))).ok);
});
test('remarcar para horário ocupado preserva os dois agendamentos',async()=>{
  const db=seed(),c=ctx(db);const a=await run('confirmarAgendamento',slot,c);
  await run('confirmarAgendamento',{...slot,time:'10:00'},ctx(db,{uid:'u2'}));
  const r=await run('reagendarServico',{appointmentId:a.data.appointmentId,date:slot.date,time:'10:00',confirmed:true},c);
  assert.equal(r.ok,false);assert.equal((await db.get('appointments/'+a.data.appointmentId)).time,slot.time);
});
test('cancelamento autorizado libera horário e terceiro não cancela',async()=>{
  const db=seed(),c=ctx(db);const a=await run('confirmarAgendamento',slot,c);
  const data={appointmentId:a.data.appointmentId,confirmed:true};
  assert.equal((await run('cancelarAgendamento',data,ctx(db,{uid:'u3'}))).ok,false);
  assert.ok((await run('cancelarAgendamento',data,c)).ok);
  assert.equal((await db.get('appointments/'+a.data.appointmentId)).status,'cancelled');
  assert.equal((await run('cancelarAgendamento',data,c)).data.already,true);
  assert.ok((await run('confirmarAgendamento',slot,ctx(db,{uid:'u2'}))).ok);
});
test('fixture de transação descarta gravações se houver falha',async()=>{
  const db=seed();await assert.rejects(db.runTransaction(async tx=>{tx.set('orders/o',{status:'pending'});throw Error('falha')}));
  assert.equal(await db.get('orders/o'),null);
});
test('orçamento rejeitado ou pedido pago não pode ser contratado novamente',async()=>{
  const db=seed(),c=ctx(db);await db.set('resolveRequests/r',{clientId:'u1',orderId:'o',status:'open'});
  await db.set('orders/o',{clientId:'u1',status:'pending',paymentStatus:'paid'});
  await db.set('resolveProposals/a',{requestId:'r',providerId:'p1',status:'sent',total:100});
  const data={requestId:'r',proposalId:'a',confirmed:true};
  assert.equal((await run('aceitarOrcamento',data,c)).ok,false);
  await db.set('orders/o',{paymentStatus:'unpaid'},{merge:true});
  await db.set('resolveProposals/a',{status:'rejected'},{merge:true});
  assert.equal((await run('aceitarOrcamento',data,c)).ok,false);
});
test('intenções simultâneas de cobrança não duplicam nem aprovam o pagamento',async()=>{
  const db=seed(),c=ctx(db);
  await db.set('orders/one',{clientId:'u1',status:'accepted',paymentStatus:'unpaid',price:100});
  const [a,b]=await Promise.all([
    run('iniciarCobranca',{orderId:'one',method:'pix',confirmed:true,idempotencyKey:'a'},c),
    run('iniciarCobranca',{orderId:'one',method:'pix',confirmed:true,idempotencyKey:'b'},c)
  ]);
  assert.equal(a.data.intentId,b.data.intentId);
  assert.equal((await db.query('paymentIntents',()=>true)).length,1);
  assert.equal((await db.get('orders/one')).paymentStatus,'unpaid');
  assert.equal(a.data.approved,false);assert.equal(b.data.approved,false);
});
test('avaliação concorrente usa o mesmo ID esperado pelo aplicativo e recusa nota fracionária',async()=>{
 const db=seed(),c=ctx(db);await db.set('orders/o1',{clientId:'u1',providerId:'p1',status:'completed'});
 assert.equal((await run('cadastrarAvaliacao',{orderId:'o1',stars:4.5},c)).ok,false);
 const [a,b]=await Promise.all([run('cadastrarAvaliacao',{orderId:'o1',stars:5},c),run('cadastrarAvaliacao',{orderId:'o1',stars:5},c)]);
 assert.ok(a.ok&&b.ok);assert.equal(a.data.reviewId,'o1_u1');assert.equal(b.data.reviewId,'o1_u1');
 assert.equal((await db.query('reviews',()=>true)).length,1);
});
test('status pago sem registro de pagamento compatível não conclui pedido',async()=>{
 const db=seed(),c=ctx(db);await db.set('orders/o1',{clientId:'u1',providerId:'p1',status:'inProgress',lifecycle:'aguardando_confirmacao_conclusao',paymentStatus:'paid',transactionId:'x',price:100});
 const data={orderId:'o1',lifecycle:'concluido',confirmed:true};
 assert.equal((await run('atualizarStatusPedido',data,c)).ok,false);
 await db.set('payments/x',{userId:'u1',orderId:'wrong',amount:100,status:'approved'});
 assert.equal((await run('atualizarStatusPedido',data,c)).ok,false);
 assert.equal((await db.get('orders/o1')).status,'inProgress');
});
