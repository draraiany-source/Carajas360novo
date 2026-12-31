'use strict';
// Jornada integrada ponta a ponta dos 4 perfis (Cliente, Prestador, Empresa, Admin)
// contra os emuladores reais (Auth, Firestore, Functions) com dados 100% fictícios em loopback.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

const PROJECT = 'demo-carajas360';
const DB = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents/`;
const AUTH_SIGNUP = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key';
const AUTH_SIGNIN = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key';
const FN = `http://127.0.0.1:5001/${PROJECT}/us-central1/`;

function safety(env) {
  for (const [k, v] of Object.entries({
    RUN_FULL_JOURNEY_QA: '1',
    APP_ENV: 'local',
    GCLOUD_PROJECT: PROJECT,
    GOOGLE_CLOUD_PROJECT: PROJECT,
    FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
    FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080',
    PAYMENTS_ENABLED: 'false',
    AI_ENABLED: 'false',
    PUSH_ENABLED: 'false',
  })) {
    assert.equal(env[k], v, `Ambiente recusado: ${k}=${env[k]}`);
  }
  assert.notEqual(env.AI_360_ENABLED, 'true', '360 AI real deve permanecer desativada');
  for (const k of [
    'FIREBASE_CONFIG',
    'FIREBASE_TOKEN',
    'GOOGLE_APPLICATION_CREDENTIALS',
    'MERCADOPAGO_ACCESS_TOKEN',
    'OPENAI_API_KEY',
    'GEMINI_API_KEY',
  ]) {
    assert.ok(!env[k], `Credencial real recusada em QA: ${k}`);
  }
}

let count = 0;
const pass = (label) => console.log(`PASS_JOURNEY ${++count} ${label}`);

async function req(url, { method = 'GET', token, data } = {}) {
  assert.match(url, /^http:\/\/127\.0\.0\.1:(8080|9099|5001)\//);
  const r = await fetch(url, {
    method,
    redirect: 'error',
    signal: AbortSignal.timeout(45000),
    headers: {
      ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
  });
  const text = await r.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: r.status, json };
}

function ok(r, label) {
  assert.equal(r.status, 200, `${label} HTTP ${r.status}: ${JSON.stringify(r.json).slice(0, 300)}`);
  return r.json;
}

function toFsValue(x) {
  if (x === null || x === undefined) return { nullValue: null };
  if (typeof x === 'boolean') return { booleanValue: x };
  if (typeof x === 'number') {
    return Number.isInteger(x) ? { integerValue: String(x) } : { doubleValue: x };
  }
  if (Array.isArray(x)) return { arrayValue: { values: x.map(toFsValue) } };
  if (typeof x === 'object') {
    return {
      mapValue: {
        fields: Object.fromEntries(Object.entries(x).map(([k, v]) => [k, toFsValue(v)])),
      },
    };
  }
  return { stringValue: String(x) };
}

function fromFsValue(v) {
  if (!v || 'nullValue' in v) return null;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('stringValue' in v) return v.stringValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromFsValue);
  if ('mapValue' in v) {
    return Object.fromEntries(
      Object.entries(v.mapValue.fields || {}).map(([k, val]) => [k, fromFsValue(val)]),
    );
  }
  return v;
}

async function createAccount(role, suffix) {
  const email = `${role}-${suffix}@example.test`;
  const password = `QA-only-${suffix}!`;
  const u = ok(
    await req(AUTH_SIGNUP, {
      method: 'POST',
      data: { email, password, returnSecureToken: true },
    }),
    `Auth signup ${role}`,
  );
  return { uid: u.localId, token: u.idToken, email, password };
}

async function seed(path, fields) {
  const mask = Object.keys(fields)
    .map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`)
    .join('&');
  ok(
    await req(`${DB}${path}?${mask}`, {
      method: 'PATCH',
      token: 'owner',
      data: {
        fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, toFsValue(v)])),
      },
    }),
    `Seed ${path}`,
  );
}

async function patchAsUser(path, account, fields) {
  const mask = Object.keys(fields)
    .map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`)
    .join('&');
  return req(`${DB}${path}?${mask}`, {
    method: 'PATCH',
    token: account.token,
    data: {
      fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, toFsValue(v)])),
    },
  });
}

async function readDoc(path, token = 'owner') {
  const r = await req(`${DB}${path}`, { token });
  if (r.status === 404) return null;
  ok(r, `Read ${path}`);
  return Object.fromEntries(
    Object.entries(r.json.fields || {}).map(([k, v]) => [k, fromFsValue(v)]),
  );
}

async function call(name, account, data, expectedError) {
  const r = await req(`${FN}${name}`, {
    method: 'POST',
    token: account?.token,
    data: { data: data || {} },
  });
  if (expectedError) {
    assert.equal(
      r.json?.error?.status,
      expectedError,
      `${name} esperado ${expectedError}, veio HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 300)}`,
    );
    return r.json.error;
  }
  return ok(r, `Callable ${name}`).result;
}

async function workflow() {
  safety(process.env);
  const suffix = randomUUID().slice(0, 8);

  // 1. Criar 4 perfis reais (Cliente, Prestador, Empresa, Admin) + conta dedicada LGPD
  const [client, provider, companyOwner, admin, lgpdUser] = await Promise.all([
    createAccount('client', suffix),
    createAccount('provider', suffix),
    createAccount('company', suffix),
    createAccount('admin', suffix),
    createAccount('lgpd', suffix),
  ]);

  await Promise.all([
    seed(`users/${client.uid}`, { type: 'client', name: 'Cliente QA', city: 'Parauapebas', xp: 50 }),
    seed(`users/${provider.uid}`, { type: 'provider', name: 'Prestador QA', city: 'Parauapebas', xp: 50 }),
    seed(`users/${companyOwner.uid}`, { type: 'company', name: 'Empresa QA', city: 'Parauapebas', xp: 50 }),
    seed(`users/${admin.uid}`, { type: 'admin', name: 'Admin QA', city: 'Parauapebas', xp: 50 }),
    seed(`users/${lgpdUser.uid}`, {
      type: 'provider',
      name: 'Titular LGPD',
      email: lgpdUser.email,
      phone: '94991234567',
      cpf: '12345678901',
      city: 'Parauapebas',
      xp: 50,
    }),
    seed(`providers/${provider.uid}`, {
      userId: provider.uid,
      name: 'Prestador QA',
      city: 'Parauapebas',
      categories: ['eletricista'],
      active: true,
      verified: true,
      rating: 5.0,
      totalReviews: 0,
    }),
    seed(`providers/${lgpdUser.uid}`, {
      userId: lgpdUser.uid,
      name: 'Titular LGPD',
      city: 'Parauapebas',
      categories: ['encanador'],
      active: true,
      verified: true,
    }),
  ]);

  // Admin configura comissão (12%), cashback (5%), publicidade regional e planos comerciais sem preços fixos; cliente é bloqueado (403)
  const clientConfigDenied = await patchAsUser('config/platform', client, { commissionRate: 0.01 });
  assert.equal(clientConfigDenied.status, 403);
  const adminPlatformSave = await patchAsUser('config/platform', admin, {
    commissionRate: 0.12,
    cashbackRate: 0.05,
    regionalAdsEnabled: true,
    featuredSlotsLimit: 8,
    adApprovalRequired: true,
  });
  assert.equal(adminPlatformSave.status, 200);

  const clientPlansDenied = await patchAsUser('config/commercialPlans', client, { pricingLocked: false });
  assert.equal(clientPlansDenied.status, 403);
  const adminPlansSave = await patchAsUser('config/commercialPlans', admin, {
    pricingLocked: true,
    plans: {
      premium: { name: 'Premium Regional', badge: 'Completo', highlight: true, pricingMode: 'sob_consulta' },
    },
  });
  assert.equal(adminPlansSave.status, 200);
  pass('4 perfis provisionados + admin configura comissão (12%), cashback (5%), publicidade e planos (terceiro bloqueado 403)');

  // 2. Rascunho -> Confirmação -> Proteção contra duplicidade
  const draft = await call('criarRascunhoSolicitacao', client, {
    category: 'eletricista',
    title: 'Troca de disjuntor residencial',
    description: 'Quadro apresentando aquecimento no chuveiro.',
    city: 'Parauapebas',
    address: 'Rua A, 100',
    providerId: provider.uid,
  });
  assert.equal(draft.ok, true);
  assert.ok(draft.data.draftId);

  const confirmed1 = await call('confirmarSolicitacao', client, {
    draftId: draft.data.draftId,
    confirmed: true,
  });
  assert.equal(confirmed1.ok, true);
  const { orderId, requestId } = confirmed1.data;
  assert.ok(orderId && requestId);

  const confirmed2 = await call('confirmarSolicitacao', client, {
    draftId: draft.data.draftId,
    confirmed: true,
  });
  assert.equal(confirmed2.ok, true);
  assert.equal(confirmed2.data.already, true);
  assert.equal(confirmed2.data.orderId, orderId);
  assert.equal(confirmed2.data.requestId, requestId);
  pass('rascunho -> confirmação cria pedido único e replay impede duplicidade');

  // 3. Aceite do prestador + cobrança bloqueada sem credenciais reais (R$ 0)
  await call('transitionOrder', provider, { orderId, action: 'accept', price: 200 });
  const charge = await call('iniciarCobranca', client, {
    orderId,
    method: 'pix',
    confirmed: true,
  });
  assert.equal(charge.ok, false);
  assert.equal(charge.code, 'aguardando_credenciais');
  assert.equal(charge.data.approved, false);
  pass('aceite do prestador e bloqueio de cobrança real (aguardando_credenciais)');

  // 4. Pagamento simulado -> início -> conclusão -> comissão 12% + repasse + cashback 5% + avaliação
  const simPayId = `pay_sim_${suffix}`;
  await seed(`payments/${simPayId}`, {
    orderId,
    userId: client.uid,
    purpose: 'order',
    status: 'approved',
    amount: 200,
    simulated: true,
  });
  await seed(`orders/${orderId}`, {
    paymentStatus: 'paid',
    transactionId: simPayId,
  });

  await call('transitionOrder', provider, { orderId, action: 'start' });
  await call('transitionOrder', provider, { orderId, action: 'complete' });

  const doneOrder = await readDoc(`orders/${orderId}`);
  assert.equal(doneOrder.status, 'completed');
  assert.equal(doneOrder.payoutProcessed, true);
  assert.equal(doneOrder.commissionRate, 0.12);
  assert.equal(doneOrder.commission, 24);
  assert.equal(doneOrder.providerAmount, 176);

  const provWallet = await readDoc(`wallets/${provider.uid}`);
  assert.equal(provWallet.balance, 176);
  pass('conclusão paga aplica comissão configurável (12% = R$24) e credita R$176 ao prestador');

  const cb1 = await call('walletOp', client, { op: 'cashback', orderId });
  assert.equal(cb1.ok, true);
  assert.equal(cb1.cashbackRate, 0.05);
  assert.equal(cb1.cashback, 10);
  const cb2 = await call('walletOp', client, { op: 'cashback', orderId });
  assert.equal(cb2.already, true);
  pass('cashback configurável (5% = R$10) creditado uma única vez ao cliente (idempotente)');

  const rev1 = await call('cadastrarAvaliacao', client, {
    orderId,
    stars: 5,
    comment: 'Excelente serviço em Parauapebas.',
  });
  assert.equal(rev1.ok, true);
  const rev2 = await call('cadastrarAvaliacao', client, {
    orderId,
    stars: 5,
    comment: 'Duplicado',
  });
  assert.equal(rev2.data.already, true);
  pass('avaliação registrada após conclusão e protegida contra duplicidade');

  // 5. Cancelamento de pedido pago + reconciliação de estorno simulado (com permissão e idempotência)
  const refundOrderId = `ord_refund_${suffix}`;
  const refundPayId = `pay_refund_${suffix}`;
  await seed(`payments/${refundPayId}`, {
    orderId: refundOrderId,
    userId: client.uid,
    purpose: 'order',
    status: 'approved',
    amount: 150,
    simulated: true,
  });
  await seed(`orders/${refundOrderId}`, {
    clientId: client.uid,
    providerId: provider.uid,
    title: 'Instalação cancelada',
    status: 'accepted',
    paymentStatus: 'paid',
    payoutProcessed: false,
    price: 150,
    transactionId: refundPayId,
  });

  await call('transitionOrder', client, {
    orderId: refundOrderId,
    action: 'cancel',
    reason: 'Cliente remarcou',
  });
  const cancelledOrder = await readDoc(`orders/${refundOrderId}`);
  assert.equal(cancelledOrder.status, 'cancelled');
  assert.equal(cancelledOrder.refundRequested, true);

  await call(
    'reconcileSimulatedRefund',
    companyOwner,
    { orderId: refundOrderId, reason: 'Invasor' },
    'PERMISSION_DENIED',
  );
  const ref1 = await call('reconcileSimulatedRefund', client, {
    orderId: refundOrderId,
    reason: 'Estorno homologação',
  });
  assert.equal(ref1.ok, true);
  assert.equal(ref1.already, false);
  assert.equal(ref1.simulated, true);
  assert.equal(ref1.refundAmount, 150);

  const ref2 = await call('reconcileSimulatedRefund', client, {
    orderId: refundOrderId,
  });
  assert.equal(ref2.ok, true);
  assert.equal(ref2.already, true);

  const refundedOrder = await readDoc(`orders/${refundOrderId}`);
  const refundedPay = await readDoc(`payments/${refundPayId}`);
  const refundAudit = await readDoc(`financialAudits/refund_sim_${refundOrderId}`);
  assert.equal(refundedOrder.paymentStatus, 'refunded');
  assert.equal(refundedPay.status, 'refunded');
  assert.equal(refundAudit.status, 'refunded_simulated');
  pass('cancelamento + estorno simulado reconciliado com auditoria, bloqueio a terceiros e idempotência');

  // 6. Empresa: edição parcial de dados/status sem perda de campos + isolamento entre usuários
  const compId = `comp_${suffix}`;
  await seed(`companies/${compId}`, {
    ownerId: companyOwner.uid,
    name: 'Carajás Engenharia Ltda',
    cnpj: '12.345.678/0001-99',
    phone: '94991112222',
    city: 'Parauapebas',
    active: true,
    verified: true,
  });
  const ownerPatch = await patchAsUser(`companies/${compId}`, companyOwner, {
    phone: '94993334444',
  });
  assert.equal(ownerPatch.status, 200);
  const intruderPatch = await patchAsUser(`companies/${compId}`, client, {
    phone: '00000000000',
  });
  assert.equal(intruderPatch.status, 403);
  const adminStatusPatch = await patchAsUser(`companies/${compId}`, admin, {
    active: false,
  });
  assert.equal(adminStatusPatch.status, 200);
  const compAfter = await readDoc(`companies/${compId}`);
  assert.equal(compAfter.name, 'Carajás Engenharia Ltda');
  assert.equal(compAfter.cnpj, '12.345.678/0001-99');
  assert.equal(compAfter.phone, '94993334444');
  assert.equal(compAfter.active, false);
  pass('empresa edita perfil e admin altera status sem perda de dados; terceiro bloqueado (403)');

  // 7. Notificações, Suporte, Feature Flags Admin e 360 AI desativada
  const nOk = await call('createNotification', provider, {
    userId: client.uid,
    title: 'Serviço finalizado',
    body: 'Seu pedido foi concluído.',
    type: 'order',
  });
  assert.equal(nOk.ok, true);
  await call(
    'createNotification',
    companyOwner,
    { userId: client.uid, title: 'Spam', body: 'Bloqueado' },
    'PERMISSION_DENIED',
  );
  const sup = await call('abrirChamadoSuporte', client, {
    subject: 'Dúvida sobre recibo',
    message: 'Como baixar comprovante?',
    orderId,
  });
  assert.equal(sup.ok, true);
  assert.ok(sup.data.ticketId);

  const flagDenied = await call('atualizarFeatureFlags', client, {
    flags: { ai360Central: true },
  });
  assert.equal(flagDenied.ok, false);
  assert.equal(flagDenied.code, 'permission-denied');

  const flagOk = await call('atualizarFeatureFlags', admin, {
    flags: { explorar: true, pagamentos: false, ai360Central: false },
  });
  assert.equal(flagOk.ok, true);

  const aiStatus = await call('central360AiStatus', client, {});
  assert.equal(aiStatus.enabled, false);
  assert.equal(aiStatus.status, 'desativada_aguardando_autorizacao');
  assert.equal(aiStatus.modules.length, 5);
  const aiDispatch = await call('central360AiDispatch', client, {
    moduleId: 'automated_support',
    payload: { message: 'Olá' },
  });
  assert.equal(aiDispatch.ok, false);
  assert.equal(aiDispatch.code, 'ai_disabled');
  pass('notificações com isolamento, suporte, feature flags admin e 360 AI real bloqueada');

  // 8. LGPD excluirMinhaConta: limpa dados pessoais, desativa prestador, preserva pedido fiscal e apaga Auth real
  const histOrderId = `ord_fiscal_${suffix}`;
  await seed(`orders/${histOrderId}`, {
    clientId: lgpdUser.uid,
    providerId: provider.uid,
    status: 'completed',
    price: 100,
    title: 'Registro fiscal preservado',
  });
  await seed(`favorites/${lgpdUser.uid}_${provider.uid}`, {
    userId: lgpdUser.uid,
    providerId: provider.uid,
  });
  await seed(`notifications/notif_lgpd_${suffix}`, {
    userId: lgpdUser.uid,
    title: 'Aviso',
    body: 'Teste',
    read: false,
  });

  const del = await call('excluirMinhaConta', lgpdUser, { confirmed: true });
  assert.equal(del.ok, true);
  assert.equal(del.data.anonymized, true);
  assert.equal(del.data.providerDeactivated, true);
  assert.equal(del.data.authDeleted, true);

  const lgpdDoc = await readDoc(`users/${lgpdUser.uid}`);
  assert.equal(lgpdDoc.status, 'deleted_lgpd');
  assert.equal(lgpdDoc.email, '');
  assert.equal(lgpdDoc.phone, '');
  assert.equal(lgpdDoc.cpf, '');

  const lgpdProv = await readDoc(`providers/${lgpdUser.uid}`);
  assert.equal(lgpdProv.active, false);
  assert.equal(lgpdProv.status, 'deleted_lgpd');

  const preservedFiscal = await readDoc(`orders/${histOrderId}`);
  assert.ok(preservedFiscal && preservedFiscal.price === 100);

  const signInAfter = await req(AUTH_SIGNIN, {
    method: 'POST',
    data: {
      email: lgpdUser.email,
      password: lgpdUser.password,
      returnSecureToken: true,
    },
  });
  assert.notEqual(signInAfter.status, 200, 'Login após exclusão LGPD deveria falhar no Auth');
  pass('LGPD excluirMinhaConta anonimiza PII, desativa prestador, preserva fiscal e exclui Firebase Auth');

  console.log(`CONCLUÍDO: ${count} verificações integradas da jornada completa de 4 perfis.`);
}

module.exports = { safety };
if (require.main === module) {
  workflow().catch((e) => {
    console.error('FAIL_JOURNEY:', e.message);
    process.exitCode = 1;
  });
}
