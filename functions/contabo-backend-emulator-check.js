'use strict';

/**
 * Teste E2E REAL da arquitetura substituta SEM PLANO BLAZE:
 * - Usa SOMENTE Auth Emulator + Firestore Emulator (equivalente ao Firebase Spark gratuito).
 * - NÃO usa Functions Emulator nem Storage Emulator!
 * - Sobe o servidor próprio real (`functions/server.js`) em porta loopback efêmera com volume
 *   temporário de armazenamento persistente Contabo e exercita ponta a ponta:
 *   1. Healthcheck (`blazeRequired: false`, 61 callables) + bloqueio 410 de rotas legadas
 *   2. Autenticação real via Firebase ID Token (401 anônimo / token inválido)
 *   3. Solicitação + proteção contra duplicidade + aceite + comissão 15% + cashback + avaliação + sync de nota sem trigger Blaze
 *   4. Marketplace completo (produto, reserva concorrente, estoque, aceite, simulação, logística, estorno)
 *   5. Documentos privados de prestador via callables sem Firebase Storage
 *   6. Armazenamento persistente Contabo (público: avatar/loja; privado: chat_media + assinatura HMAC + bloqueio a terceiros/XSS)
 *   7. Notificações, isolamento entre empresas, feature flags admin, 360 AI desativada e LGPD (excluirMinhaConta com Auth)
 *   8. Jobs agendados internos (lembretesAgenda, cleanupOldOrders) com proteção por segredo
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { createAppServer } = require('./server');

const PROJECT = 'demo-carajas360';
const DB = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents/`;
const AUTH_SIGNUP = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key';
const AUTH_SIGNIN = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key';

const PNG_1PX_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR7sAAAAASUVORK5CYII=';
const PDF_MIN_B64 = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF').toString('base64');

let count = 0;
const pass = (label) => console.log(`PASS_CONTABO ${++count} ${label}`);

function safety(env) {
  assert.equal(env.RUN_CONTABO_BACKEND_QA, '1', 'Opt-in RUN_CONTABO_BACKEND_QA=1 obrigatório');
  assert.equal(env.APP_ENV, 'local', 'Somente APP_ENV=local permitido');
  assert.equal(env.GCLOUD_PROJECT, PROJECT, 'Somente projeto demo-carajas360 permitido');
  assert.equal(env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099');
  assert.equal(env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080');
  assert.equal(env.PAYMENTS_ENABLED, 'false');
  assert.notEqual(env.AI_360_ENABLED, 'true');
  for (const k of ['FIREBASE_TOKEN', 'GOOGLE_APPLICATION_CREDENTIALS', 'MERCADOPAGO_ACCESS_TOKEN', 'OPENAI_API_KEY', 'GEMINI_API_KEY']) {
    assert.ok(!env[k], `Credencial real recusada: ${k}`);
  }
}

async function req(url, { method = 'GET', token, headers = {}, data } = {}) {
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\//);
  const r = await fetch(url, {
    method,
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
    headers: {
      ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
  });
  const bytes = Buffer.from(await r.arrayBuffer());
  let json = null;
  try {
    json = JSON.parse(bytes.toString('utf8'));
  } catch {}
  return { status: r.status, json, bytes, headers: r.headers };
}

function toFsValue(x) {
  if (x === null || x === undefined) return { nullValue: null };
  if (typeof x === 'boolean') return { booleanValue: x };
  if (typeof x === 'number') return Number.isInteger(x) ? { integerValue: String(x) } : { doubleValue: x };
  if (Array.isArray(x)) return { arrayValue: { values: x.map(toFsValue) } };
  if (typeof x === 'object') {
    return { mapValue: { fields: Object.fromEntries(Object.entries(x).map(([k, v]) => [k, toFsValue(v)])) } };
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
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, val]) => [k, fromFsValue(val)]));
  return v;
}

async function createAccount(role, suffix) {
  const email = `${role}-${suffix}@example.test`;
  const password = `QA-contabo-${suffix}!`;
  const r = await req(AUTH_SIGNUP, { method: 'POST', data: { email, password, returnSecureToken: true } });
  assert.equal(r.status, 200, `Auth signup ${role} falhou: ${r.status}`);
  return { uid: r.json.localId, token: r.json.idToken, email, password };
}

async function seed(docPath, fields) {
  const mask = Object.keys(fields).map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&');
  const r = await req(`${DB}${docPath}?${mask}`, {
    method: 'PATCH',
    token: 'owner',
    data: { fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, toFsValue(v)])) },
  });
  assert.equal(r.status, 200, `Seed ${docPath} falhou: HTTP ${r.status}`);
}

async function readDoc(docPath) {
  const r = await req(`${DB}${docPath}`, { token: 'owner' });
  if (r.status === 404) return null;
  assert.equal(r.status, 200, `Read ${docPath} falhou: HTTP ${r.status}`);
  return Object.fromEntries(Object.entries(r.json.fields || {}).map(([k, v]) => [k, fromFsValue(v)]));
}

async function workflow() {
  safety(process.env);
  const tmpStorage = fs.mkdtempSync(path.join(os.tmpdir(), 'c360-contabo-e2e-'));
  const cronSecret = 'contabo-cron-secret-qa-32-bytes!';
  const { server } = createAppServer({
    env: {
      ...process.env,
      STORAGE_ROOT: tmpStorage,
      STORAGE_SIGNING_SECRET: 'contabo-storage-signing-secret-qa!',
      INTERNAL_CRON_SECRET: cronSecret,
      ENABLE_INTERNAL_SCHEDULER: 'false',
      MARKETPLACE_SIMULATION_ENABLED: 'true',
      FUNCTIONS_EMULATOR: 'true', // permite simulação local demo sem cobrança real
    },
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const API = `http://127.0.0.1:${port}`;

  async function callFn(name, account, data, expectedStatus) {
    const r = await req(`${API}/api/fn/${name}`, {
      method: 'POST',
      token: account?.token,
      data: { data: data || {} },
    });
    if (expectedStatus) {
      assert.equal(r.status, expectedStatus, `fn ${name} esperado HTTP ${expectedStatus}, veio ${r.status}: ${JSON.stringify(r.json)}`);
      return r.json;
    }
    assert.equal(r.status, 200, `fn ${name} falhou HTTP ${r.status}: ${JSON.stringify(r.json)}`);
    return r.json.result;
  }

  try {
    // 1. Healthcheck + bloqueio de rotas legadas + autenticação obrigatória
    const health = await req(`${API}/api/healthz`);
    assert.equal(health.status, 200);
    assert.equal(health.json.ok, true);
    assert.equal(health.json.blazeRequired, false);
    assert.equal(health.json.callablesCount, 61);
    assert.equal(health.json.paymentsEnabled, false);
    assert.equal(health.json.ai360RealEnabled, false);

    const legacy = await req(`${API}/api/fn/generatePixHttp`, { method: 'POST', data: {} });
    assert.equal(legacy.status, 410);

    await callFn('transitionOrder', null, { orderId: 'x', action: 'accept' }, 401);
    const badTok = await req(`${API}/api/fn/central360AiStatus`, {
      method: 'POST',
      token: 'token-invalido-forjado',
      data: { data: {} },
    });
    assert.equal(badTok.status, 401);
    pass('healthz (61 callables, blazeRequired=false), 410 legado e 401 sem token/token inválido');

    // 2. Provisionar 4 perfis + entregador + conta LGPD (somente Auth + Firestore Spark)
    const suffix = randomUUID().slice(0, 8);
    const [client, provider, seller, driver, admin, lgpdUser] = await Promise.all([
      createAccount('cli', suffix),
      createAccount('prov', suffix),
      createAccount('sell', suffix),
      createAccount('drv', suffix),
      createAccount('adm', suffix),
      createAccount('lgpd', suffix),
    ]);

    const storeId = `store_${suffix}`;
    const roomId = [client.uid, provider.uid].sort().join('_');

    await Promise.all([
      seed(`users/${client.uid}`, { type: 'client', name: 'Cliente Contabo', city: 'Parauapebas', xp: 50 }),
      seed(`users/${provider.uid}`, { type: 'provider', name: 'Prestador Contabo', city: 'Parauapebas', xp: 50 }),
      seed(`users/${seller.uid}`, { type: 'company', name: 'Lojista Contabo', city: 'Parauapebas', xp: 50 }),
      seed(`users/${driver.uid}`, { type: 'deliverer', name: 'Entregador Contabo', city: 'Parauapebas', status: 'active', active: true, verified: true, xp: 50 }),
      seed(`users/${admin.uid}`, { type: 'admin', name: 'Admin Contabo', city: 'Parauapebas', xp: 50 }),
      seed(`users/${lgpdUser.uid}`, { type: 'provider', name: 'Titular LGPD', email: lgpdUser.email, phone: '94999990000', cpf: '11122233344', xp: 50 }),
      seed(`providers/${provider.uid}`, {
        userId: provider.uid, name: 'Prestador Contabo', city: 'Parauapebas',
        categories: ['eletricista'], active: true, verified: true, rating: 0, totalReviews: 0,
      }),
      seed(`providers/${lgpdUser.uid}`, {
        userId: lgpdUser.uid, name: 'Titular LGPD', city: 'Parauapebas',
        categories: ['encanador'], active: true, verified: false,
      }),
      seed(`stores/${storeId}`, {
        ownerId: seller.uid, name: 'Loja Contabo', city: 'Parauapebas',
        active: true, verified: true, productCount: 0,
      }),
      seed(`chatRooms/${roomId}`, { participants: [client.uid, provider.uid] }),
    ]);
    pass('6 contas reais provisionadas no emulador Spark (Auth + Firestore, sem Functions/Storage Emulator)');

    // 3. Fluxo de serviço via backend próprio: rascunho -> confirmação idempotente -> aceite -> pagamento simulado -> comissão 15% -> cashback 2% -> avaliação + sync de nota sem trigger Blaze
    const draft = await callFn('criarRascunhoSolicitacao', client, {
      category: 'eletricista',
      title: 'Instalação quadro Contabo',
      description: 'Instalação completa com DR.',
      city: 'Parauapebas',
      providerId: provider.uid,
    });
    const c1 = await callFn('confirmarSolicitacao', client, { draftId: draft.data.draftId, confirmed: true });
    const c2 = await callFn('confirmarSolicitacao', client, { draftId: draft.data.draftId, confirmed: true });
    assert.equal(c2.data.already, true);
    assert.equal(c2.data.orderId, c1.data.orderId);

    const orderId = c1.data.orderId;
    await callFn('transitionOrder', provider, { orderId, action: 'accept', price: 100 });
    const payId = `pay_contabo_${suffix}`;
    await seed(`payments/${payId}`, { orderId, userId: client.uid, purpose: 'order', status: 'approved', amount: 100 });
    await seed(`orders/${orderId}`, { paymentStatus: 'paid', transactionId: payId });

    await callFn('transitionOrder', provider, { orderId, action: 'start' });
    await callFn('transitionOrder', provider, { orderId, action: 'complete' });

    const completed = await readDoc(`orders/${orderId}`);
    assert.equal(completed.status, 'completed');
    assert.equal(completed.commissionRate, 0.15);
    assert.equal(completed.commission, 15);
    assert.equal(completed.providerAmount, 85);

    const cb = await callFn('walletOp', client, { op: 'cashback', orderId });
    assert.equal(cb.cashback, 2);

    const rev = await callFn('cadastrarAvaliacao', client, { orderId, stars: 5, comment: 'Excelente' });
    assert.equal(rev.ok, true);
    const provAfter = await readDoc(`providers/${provider.uid}`);
    assert.equal(provAfter.rating, 5);
    assert.equal(provAfter.totalReviews, 1);
    pass('serviço completo via backend próprio (duplicidade, comissão 15%=R$15, repasse R$85, cashback R$2, avaliação + sync nota sem Blaze)');

    // 4. Marketplace completo via backend próprio (produto, dupla reserva concorrente, aceite, simulação, logística, repasse 85%/15%, estorno)
    const prod = await callFn('saveMarketplaceProduct', seller, {
      storeId, name: 'Furadeira 360', category: 'ferramentas', price: 50, stock: 2, active: true,
    });
    assert.ok(prod.productId);

    const reqKey = `mkt-idem-${suffix}`;
    const orderInput = {
      items: { [prod.productId]: 1 },
      expectedTotalCents: 5000,
      requestKey: reqKey,
    };
    const [r1, r2] = await Promise.all([
      callFn('createMarketplaceOrder', client, orderInput),
      callFn('createMarketplaceOrder', client, orderInput),
    ]);
    assert.equal(r1.orderId, r2.orderId);
    const prodAfter = await readDoc(`products/${prod.productId}`);
    assert.equal(prodAfter.stock, 1, 'Concorrência deve baixar estoque exatamente 1 vez');

    await callFn('transitionOrder', seller, { orderId: r1.orderId, action: 'accept' });
    assert.equal((await callFn('simulateMarketplacePayment', client, { orderId: r1.orderId, action: 'start', method: 'pix' })).state.status, 'pending');
    assert.equal((await callFn('simulateMarketplacePayment', client, { orderId: r1.orderId, action: 'approve' })).state.status, 'approved');
    assert.equal((await callFn('simulateMarketplaceFulfillment', client, { orderId: r1.orderId, action: 'request', mode: 'delivery' })).state.status, 'requested');
    await callFn('simulateMarketplaceFulfillment', seller, { orderId: r1.orderId, action: 'prepare' });
    await callFn('simulateMarketplaceFulfillment', seller, { orderId: r1.orderId, action: 'ready' });
    await callFn('simulateMarketplaceFulfillment', seller, { orderId: r1.orderId, action: 'assign', driverId: driver.uid });
    await callFn('simulateMarketplaceFulfillment', driver, { orderId: r1.orderId, action: 'accept_driver' });
    await callFn('simulateMarketplaceFulfillment', driver, { orderId: r1.orderId, action: 'collect' });
    await callFn('simulateMarketplaceFulfillment', driver, { orderId: r1.orderId, action: 'arrive' });
    await callFn('simulateMarketplaceFulfillment', client, { orderId: r1.orderId, action: 'confirm' });
    const settled = await callFn('simulateMarketplacePayment', seller, { orderId: r1.orderId, action: 'settle' });
    assert.equal(settled.state.simulatedPayoutCents, 4250);
    assert.equal(settled.state.commissionCents, 750);
    const reversed = await callFn('simulateMarketplacePayment', client, { orderId: r1.orderId, action: 'reverse' });
    assert.equal(reversed.state.status, 'reversed');
    pass('marketplace ponta a ponta via backend Contabo (concorrência idempotente, estoque, logística, comissão 15%=750 centavos, estorno)');

    // 5. Documentos privados de prestador via backend próprio (sem Firebase Storage)
    const docSubmit = await callFn('submitProviderDocuments', lgpdUser, {
      documentBase64: PNG_1PX_B64,
      selfieBase64: PNG_1PX_B64,
      certificates: ['NR-10 QA'],
    });
    assert.equal(docSubmit.status, 'pending');
    await callFn('readProviderDocument', client, {
      providerId: lgpdUser.uid, submissionId: docSubmit.submissionId, kind: 'document',
    }, 403);
    const readAdmin = await callFn('readProviderDocument', admin, {
      providerId: lgpdUser.uid, submissionId: docSubmit.submissionId, kind: 'document',
    });
    assert.equal(readAdmin.base64, PNG_1PX_B64);
    const approved = await callFn('reviewProviderDocuments', admin, {
      providerId: lgpdUser.uid, submissionId: docSubmit.submissionId, decision: 'approved',
    });
    assert.equal(approved.status, 'approved');
    pass('documentos privados de prestador enviados, isolados (403 terceiro), lidos e aprovados sem Firebase Storage');

    // 6. Armazenamento persistente Contabo: público (avatar/loja) e privado (chat_media + HMAC + bloqueios)
    const avatarUp = await req(`${API}/api/storage/upload`, {
      method: 'POST',
      token: client.token,
      data: { scope: 'users', targetId: client.uid, kind: 'photo', fileName: 'avatar.png', base64: PNG_1PX_B64 },
    });
    assert.equal(avatarUp.status, 200);
    assert.equal(avatarUp.json.result.storage, 'contabo_persistent');
    const avatarGet = await req(`${API}${avatarUp.json.result.url}`);
    assert.equal(avatarGet.status, 200);
    assert.deepEqual(avatarGet.bytes, Buffer.from(PNG_1PX_B64, 'base64'));

    const storeHijack = await req(`${API}/api/storage/upload`, {
      method: 'POST',
      token: client.token,
      data: { scope: 'stores', targetId: storeId, kind: 'logo', fileName: 'logo.png', base64: PNG_1PX_B64 },
    });
    assert.equal(storeHijack.status, 403);

    const xssUpload = await req(`${API}/api/storage/upload`, {
      method: 'POST',
      token: client.token,
      data: { scope: 'users', targetId: client.uid, kind: 'photo', fileName: 'bad.png', base64: Buffer.from('<svg onload=alert(1)>').toString('base64') },
    });
    assert.equal(xssUpload.status, 400);

    const docViaStorage = await req(`${API}/api/storage/upload`, {
      method: 'POST',
      token: provider.token,
      data: { scope: 'providers', targetId: provider.uid, kind: 'document', fileName: 'rg.png', base64: PNG_1PX_B64 },
    });
    assert.equal(docViaStorage.status, 403);

    const chatUp = await req(`${API}/api/storage/upload`, {
      method: 'POST',
      token: client.token,
      data: { scope: 'chat_media', targetId: roomId, fileName: 'comprovante.pdf', base64: PDF_MIN_B64 },
    });
    assert.equal(chatUp.status, 200);
    assert.equal(chatUp.json.result.visibility, 'private');
    const chatRelPath = chatUp.json.result.path;

    // Público bloqueado, anônimo bloqueado, terceiro autenticado bloqueado, assinatura adulterada bloqueada
    assert.equal((await req(`${API}/api/storage/public/${chatRelPath}`)).status, 403);
    assert.equal((await req(`${API}/api/storage/private/${chatRelPath}`)).status, 401);
    assert.equal((await req(`${API}/api/storage/private/${chatRelPath}`, { token: seller.token })).status, 403);
    assert.equal((await req(`${API}${chatUp.json.result.url.slice(0, -4)}0000`)).status, 401);

    // Participante lê via Bearer e via URL assinada HMAC
    const chatByProv = await req(`${API}/api/storage/private/${chatRelPath}`, { token: provider.token });
    assert.equal(chatByProv.status, 200);
    assert.deepEqual(chatByProv.bytes, Buffer.from(PDF_MIN_B64, 'base64'));
    const chatBySigned = await req(`${API}${chatUp.json.result.url}`);
    assert.equal(chatBySigned.status, 200);
    assert.deepEqual(chatBySigned.bytes, Buffer.from(PDF_MIN_B64, 'base64'));
    pass('storage persistente Contabo validado (avatar público, chat_media privado, HMAC, 403 terceiro, 400 XSS, bloqueio doc identidade)');

    // 7. Notificações, 360 AI desativada, LGPD excluirMinhaConta (Auth deletado) e jobs internos
    const notifOk = await callFn('createNotification', provider, {
      userId: client.uid, title: 'Aviso Contabo', body: 'Tudo certo!', type: 'order',
    });
    assert.equal(notifOk.ok, true);
    await callFn('createNotification', seller, { userId: provider.uid, title: 'Spam', body: 'No' }, 403);

    const aiStatus = await callFn('central360AiStatus', client, {});
    assert.equal(aiStatus.enabled, false);
    assert.equal(aiStatus.status, 'desativada_aguardando_autorizacao');

    const delLgpd = await callFn('excluirMinhaConta', lgpdUser, { confirmed: true });
    assert.equal(delLgpd.ok, true);
    assert.equal(delLgpd.data.authDeleted, true);
    const signInDeleted = await req(AUTH_SIGNIN, {
      method: 'POST',
      data: { email: lgpdUser.email, password: lgpdUser.password, returnSecureToken: true },
    });
    assert.notEqual(signInDeleted.status, 200);

    // Jobs agendados internos sem Cloud Scheduler / Blaze
    const jobUnauth = await req(`${API}/api/internal/jobs/lembretesAgenda`, { method: 'POST' });
    assert.equal(jobUnauth.status, 401);
    const jobOk = await req(`${API}/api/internal/jobs/lembretesAgenda`, {
      method: 'POST',
      headers: { 'X-Internal-Cron-Secret': cronSecret },
    });
    assert.equal(jobOk.status, 200);
    const jobCleanup = await req(`${API}/api/internal/jobs/cleanupOldOrders`, {
      method: 'POST',
      headers: { 'X-Internal-Cron-Secret': cronSecret },
    });
    assert.equal(jobCleanup.status, 200);
    pass('notificações isoladas, 360 AI OFF, LGPD com exclusão real no Auth e jobs agendados internos aprovados');

    console.log(`CONCLUÍDO: ${count} verificações E2E completas da arquitetura Contabo sem plano Blaze.`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpStorage, { recursive: true, force: true });
  }
}

if (require.main === module) {
  workflow().catch((e) => {
    console.error('FAIL_CONTABO:', e?.stack || e?.message || e);
    process.exitCode = 1;
  });
}
