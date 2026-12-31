const test = require('node:test');
const assert = require('node:assert/strict');
const { canPayout, resolveCommissionRate, resolveCashbackRate } = require('../orderPolicy');
const { createRefundService, isSimulatedRefundAllowed } = require('./refund');

function makeTxDb(initial) {
  const store = new Map(Object.entries(initial).map(([k, v]) => [k, structuredClone(v)]));
  return {
    dump: () => Object.fromEntries([...store.entries()].map(([k, v]) => [k, structuredClone(v)])),
    async runTransaction(fn) {
      const staged = new Map();
      const tx = {
        async get(path) {
          if (staged.has(path)) return structuredClone(staged.get(path));
          return store.has(path) ? structuredClone(store.get(path)) : null;
        },
        set(path, patch, { merge } = {}) {
          const prev = merge ? (staged.get(path) || store.get(path) || {}) : {};
          staged.set(path, { ...structuredClone(prev), ...structuredClone(patch) });
        },
      };
      const out = await fn(tx);
      for (const [k, v] of staged.entries()) store.set(k, v);
      return out;
    },
  };
}

const DEMO_ENV = {
  FUNCTIONS_EMULATOR: 'true',
  APP_ENV: 'local',
  GCLOUD_PROJECT: 'demo-carajas360',
  PAYMENTS_ENABLED: 'false',
};

test('comissão e cashback editáveis pelo admin respeitam limites seguros (comissão 1%-30%, cashback 0%-15%)', () => {
  assert.equal(resolveCommissionRate(undefined), 0.15);
  assert.equal(resolveCommissionRate(0.12), 0.12);
  assert.equal(resolveCommissionRate(0.20), 0.20);
  assert.equal(resolveCommissionRate(0), 0.15);
  assert.equal(resolveCommissionRate(0.90), 0.15);

  assert.equal(resolveCashbackRate(undefined), 0.02);
  assert.equal(resolveCashbackRate(0), 0);
  assert.equal(resolveCashbackRate(0.05), 0.05);
  assert.equal(resolveCashbackRate(0.15), 0.15);
  assert.equal(resolveCashbackRate(-0.01), 0.02);
  assert.equal(resolveCashbackRate(0.50), 0.02);

  const custom = canPayout({
    status: 'completed',
    paymentStatus: 'paid',
    payoutProcessed: false,
    providerId: 'prov-1',
    price: 200,
    orderId: 'ord-1',
    paymentOrderId: 'ord-1',
    gatewayStatus: 'approved',
    paidAmount: 200,
    commissionRate: 0.12,
  });
  assert.equal(custom.ok, true);
  assert.equal(custom.commissionRate, 0.12);
  assert.equal(custom.commission, 24);
  assert.equal(custom.providerAmount, 176);
});

test('estorno simulado é bloqueado fora do emulador demo ou com pagamentos reais ligados', async () => {
  assert.equal(isSimulatedRefundAllowed({ APP_ENV: 'prod', GCLOUD_PROJECT: 'carajas360-a17c5' }), false);
  assert.equal(isSimulatedRefundAllowed({ ...DEMO_ENV, PAYMENTS_ENABLED: 'true' }), false);
  const db = makeTxDb({});
  const svc = createRefundService({ db, env: { APP_ENV: 'homolog', GCLOUD_PROJECT: 'carajas360-hml' } });
  await assert.rejects(
    () => svc.reconcileSimulatedRefund({ orderId: 'o1', actorUid: 'cli-1' }),
    /somente em emulador local demo/,
  );
});

test('estorno simulado reconcilia pedido cancelado pago, atualiza pagamento/auditoria e impede duplicação', async () => {
  const db = makeTxDb({
    'orders/o1': {
      clientId: 'cli-1',
      providerId: 'prov-1',
      status: 'cancelled',
      paymentStatus: 'paid',
      refundRequested: true,
      price: 150,
      transactionId: 'pay-1',
    },
    'payments/pay-1': { orderId: 'o1', userId: 'cli-1', status: 'approved', amount: 150 },
  });
  const svc = createRefundService({ db, env: DEMO_ENV, now: () => '2026-12-28T22:20:00Z' });
  const first = await svc.reconcileSimulatedRefund({ orderId: 'o1', actorUid: 'cli-1', reason: 'Desistência' });
  assert.equal(first.ok, true);
  assert.equal(first.already, false);
  assert.equal(first.refundStatus, 'refunded');
  assert.equal(first.refundAmount, 150);

  const second = await svc.reconcileSimulatedRefund({ orderId: 'o1', actorUid: 'cli-1' });
  assert.equal(second.ok, true);
  assert.equal(second.already, true);

  const dump = db.dump();
  assert.equal(dump['orders/o1'].paymentStatus, 'refunded');
  assert.equal(dump['payments/pay-1'].status, 'refunded');
  assert.equal(dump['financialAudits/refund_sim_o1'].status, 'refunded_simulated');
});

test('estorno simulado recusa terceiro não autorizado e pedido não pago', async () => {
  const db = makeTxDb({
    'orders/o-unpaid': { clientId: 'cli-1', providerId: 'prov-1', status: 'cancelled', paymentStatus: 'unpaid', price: 100 },
    'orders/o-paid': { clientId: 'cli-1', providerId: 'prov-1', status: 'cancelled', paymentStatus: 'paid', price: 100 },
  });
  const svc = createRefundService({ db, env: DEMO_ENV });
  await assert.rejects(
    () => svc.reconcileSimulatedRefund({ orderId: 'o-unpaid', actorUid: 'cli-1' }),
    /Somente pedidos pagos/,
  );
  await assert.rejects(
    () => svc.reconcileSimulatedRefund({ orderId: 'o-paid', actorUid: 'intruder' }),
    /Sem permissão/,
  );
});
