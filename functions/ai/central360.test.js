const test = require('node:test');
const assert = require('node:assert/strict');
const {
  MODULE_IDS,
  isRealAiAuthorized,
  describeStatus,
  dispatchModule,
} = require('./central360');

test('360 AI expõe os 5 módulos obrigatórios desativados por padrão', () => {
  assert.deepEqual(MODULE_IDS, [
    'automated_support',
    'business_recommendation',
    'commercial_ad_creation',
    'provider_assistance',
    'regional_info_organization',
  ]);
  const st = describeStatus({ env: {}, featureFlags: {} });
  assert.equal(st.enabled, false);
  assert.equal(st.realInferenceDisabled, true);
  assert.equal(st.status, 'desativada_aguardando_autorizacao');
  assert.equal(st.modules.length, 5);
  assert.ok(st.modules.every((m) => m.enabled === false && m.status === 'em_espera'));
});

test('360 AI permanece desativada sem autorização completa (env + endpoint + feature flag)', () => {
  assert.equal(isRealAiAuthorized({ AI_360_ENABLED: 'true' }, { ai360Central: true }), false);
  assert.equal(isRealAiAuthorized({ AI_360_ENABLED: 'true', AI_360_ENDPOINT: 'https://360ai.local' }, { ai360Central: false }), false);
  assert.equal(isRealAiAuthorized({ AI_360_ENABLED: 'false', AI_360_ENDPOINT: 'https://360ai.local' }, { ai360Central: true }), false);
  assert.equal(isRealAiAuthorized({ AI_360_ENABLED: 'true', AI_360_ENDPOINT: 'https://360ai.local' }, { ai360Central: true }), true);
});

test('360 AI bloqueia chamada real quando desativada e não invoca transporte externo', async () => {
  let called = false;
  const res = await dispatchModule({
    moduleId: 'commercial_ad_creation',
    uid: 'user-1',
    payload: { title: 'Oferta regional' },
    env: {},
    featureFlags: { ai360Central: false },
    transport: async () => {
      called = true;
      return { text: 'nunca deve rodar' };
    },
  });
  assert.equal(called, false);
  assert.equal(res.ok, false);
  assert.equal(res.code, 'ai_disabled');
  assert.equal(res.status, 'desativada_aguardando_autorizacao');
});

test('360 AI exige autenticação e valida módulo conhecido', async () => {
  const unauth = await dispatchModule({ moduleId: 'automated_support', uid: '' });
  assert.equal(unauth.code, 'unauthenticated');
  const unknown = await dispatchModule({ moduleId: 'desconhecido', uid: 'u1' });
  assert.equal(unknown.code, 'invalid-argument');
});

test('360 AI executa transporte modular somente quando explicitamente autorizada', async () => {
  let received = null;
  const res = await dispatchModule({
    moduleId: 'business_recommendation',
    uid: 'u1',
    payload: { city: 'Canaã dos Carajás', category: 'eletricista' },
    env: { AI_360_ENABLED: 'true', AI_360_ENDPOINT: 'https://360ai.grupo360tech.com.br/api' },
    featureFlags: { ai360Central: true },
    transport: async (req) => {
      received = req;
      return { recommendations: [] };
    },
  });
  assert.equal(res.ok, true);
  assert.equal(res.status, 'executado');
  assert.equal(received.moduleId, 'business_recommendation');
  assert.equal(received.uid, 'u1');
});

test('confirmAction impede duplicação de solicitação em reenvios após falha e preserva id e requestId', async () => {
  const { confirmAction } = require('./actions');
  const store = { orders: [], resolveRequests: [], aiAudit: [] };
  const ctx = {
    uid: 'cli-1',
    userName: 'Cliente Teste',
    city: 'Canaã dos Carajás',
    now: () => new Date('2026-12-28T00:00:00Z'),
    db: {
      async add(col, doc) {
        const id = `${col}_${store[col].length + 1}`;
        store[col].push({ id, data: doc });
        return id;
      },
      async query(col, pred) {
        return (store[col] || []).filter((e) => pred(e.data));
      },
    },
  };
  const action = {
    type: 'request_quote',
    actionId: 'retry_key_001',
    payload: {
      category: 'eletricista',
      title: 'Troca de disjuntor',
      description: 'Disjuntor desarmando no quadro principal',
      address: 'Centro, Canaã dos Carajás',
    },
  };
  const first = await confirmAction(ctx, action);
  const second = await confirmAction(ctx, action);
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(second.already, true);
  assert.equal(second.id, first.id);
  assert.equal(second.requestId, first.requestId);
  assert.equal(store.orders.length, 1);
  assert.equal(store.resolveRequests.length, 1);
});
