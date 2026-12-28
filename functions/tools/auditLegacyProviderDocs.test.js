const test = require('node:test');
const assert = require('node:assert/strict');
const { auditLegacyProviderDocs, detectLegacyFields } = require('./auditLegacyProviderDocs');

function makeDb(initial) {
  const data = new Map(Object.entries(initial).map(([k, v]) => [k, structuredClone(v)]));
  return {
    async get(path) {
      return data.has(path) ? structuredClone(data.get(path)) : null;
    },
    async set(path, patch, { merge } = {}) {
      const prev = merge && data.has(path) ? data.get(path) : {};
      data.set(path, { ...prev, ...patch });
    },
    async query(col) {
      const prefix = `${col}/`;
      return [...data.entries()]
        .filter(([k]) => k.startsWith(prefix))
        .map(([k, v]) => ({ id: k.slice(prefix.length), data: structuredClone(v) }));
    },
  };
}

test('auditLegacyProviderDocs bloqueia produção por padrão', async () => {
  const db = makeDb({});
  await assert.rejects(
    () => auditLegacyProviderDocs({ db, projectId: 'carajas360-a17c5', env: {} }),
    /BLOCKED/,
  );
});

test('auditLegacyProviderDocs inventaria campos legados em dryRun sem revelar valores', async () => {
  const db = makeDb({
    'providers/p1': { name: 'Prestador 1', documentUrl: 'https://secret.example/doc.png', selfieUrl: 'https://secret.example/selfie.png' },
    'providers/p2': { name: 'Prestador Limpo', active: true },
  });
  const res = await auditLegacyProviderDocs({ db, projectId: 'demo-carajas360', dryRun: true });
  assert.equal(res.scanned, 2);
  assert.equal(res.affectedCount, 1);
  assert.equal(res.sanitizedCount, 0);
  assert.equal(res.fieldCounts.documentUrl, 1);
  assert.equal(res.fieldCounts.selfieUrl, 1);
  assert.equal(JSON.stringify(res).includes('secret.example'), false);
});

test('auditLegacyProviderDocs só limpa campos legados quando há registro privado confirmado', async () => {
  const db = makeDb({
    'providers/p-with-priv': { name: 'Com Privado', documentUrl: 'https://old/a.png', certificates: ['CRM'] },
    'providers/p-no-priv': { name: 'Sem Privado', documentUrl: 'https://old/b.png' },
    'providerDocuments/p-with-priv': { submissionId: 'sub1', status: 'approved' },
  });
  const res = await auditLegacyProviderDocs({
    db,
    projectId: 'demo-carajas360',
    dryRun: false,
    requirePrivateRecord: true,
    now: () => '2026-12-28T20:00:00Z',
  });
  assert.equal(res.affectedCount, 2);
  assert.equal(res.sanitizedCount, 1);
  assert.equal(res.skippedWithoutPrivateRecord, 1);

  const cleaned = await db.get('providers/p-with-priv');
  assert.equal(cleaned.name, 'Com Privado');
  assert.equal(detectLegacyFields(cleaned).length, 0);

  const untouched = await db.get('providers/p-no-priv');
  assert.equal(untouched.documentUrl, 'https://old/b.png');
});

test('LGPD excluirMinhaConta anonimiza PII, desativa prestador, limpa favoritos/notificações e exclui Auth preservando histórico fiscal', async () => {
  const { run } = require('../platform/tools');
  const db = makeDb({
    'users/u-lgpd': { name: 'João Silva', email: 'joao@example.test', phone: '94999999999', cpf: '12345678900', status: 'active' },
    'providers/u-lgpd': { name: 'João Silva', active: true, bio: 'Eletricista', phone: '94999999999' },
    'favorites/f1': { userId: 'u-lgpd', providerId: 'p2' },
    'notifications/n1': { userId: 'u-lgpd', title: 'Aviso', read: false },
    'aiConversations/c1': { userId: 'u-lgpd', text: 'oi' },
    'serviceDrafts/d1': { clientId: 'u-lgpd', title: 'rascunho' },
    'orders/ord-fiscal': { clientId: 'u-lgpd', status: 'completed', paymentStatus: 'paid', price: 200 },
  });
  db.delete = async (path) => {
    const prev = await db.get(path);
    if (prev) await db.set(path, null, { merge: false });
  };
  let deletedAuthUid = null;
  const res = await run(
    'excluirMinhaConta',
    { confirmed: true },
    {
      uid: 'u-lgpd',
      db,
      now: () => new Date('2026-12-28T21:00:00Z'),
      deleteAuthUser: async (uid) => {
        deletedAuthUid = uid;
      },
    },
  );
  assert.equal(res.ok, true);
  assert.equal(res.data.anonymized, true);
  assert.equal(res.data.providerDeactivated, true);
  assert.equal(res.data.authDeleted, true);
  assert.equal(res.data.financialRecordsKept, true);
  assert.equal(deletedAuthUid, 'u-lgpd');

  const userAfter = await db.get('users/u-lgpd');
  assert.equal(userAfter.status, 'deleted_lgpd');
  assert.equal(userAfter.email, '');
  assert.equal(userAfter.cpf, '');
  assert.equal(userAfter.phone, '');

  const provAfter = await db.get('providers/u-lgpd');
  assert.equal(provAfter.active, false);
  assert.equal(provAfter.status, 'deleted_lgpd');

  const orderAfter = await db.get('orders/ord-fiscal');
  assert.equal(orderAfter.price, 200);
});
