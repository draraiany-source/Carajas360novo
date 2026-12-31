'use strict';

/**
 * Auditoria e saneamento seguro de campos legados de documentos em `providers`.
 *
 * REGRAS:
 * - Nunca revela valores de URLs, tokens ou PII em logs.
 * - Modo padrão é `dryRun: true` (somente inventário).
 * - Trava fail-closed contra produção (`carajas360-a17c5`) salvo opt-in explícito.
 * - Só remove campos públicos legados quando existir envio privado verificado em
 *   `providerDocuments/{providerId}` (ou quando `requirePrivateRecord === false` em limpeza explícita).
 */

const LEGACY_PUBLIC_FIELDS = Object.freeze([
  'documentUrl',
  'selfieUrl',
  'documents',
  'certificates',
]);

function assertSafeTarget(projectId, env = process.env) {
  if (!projectId) {
    throw new Error('projectId obrigatório para auditoria documental.');
  }
  if (projectId === 'carajas360-a17c5' && env.ALLOW_PROD_LEGACY_AUDIT !== 'true') {
    throw new Error(
      'BLOCKED: auditoria no projeto oficial de produção exige execução explícita autorizada (ALLOW_PROD_LEGACY_AUDIT=true).',
    );
  }
}

function detectLegacyFields(providerData) {
  if (!providerData || typeof providerData !== 'object') return [];
  return LEGACY_PUBLIC_FIELDS.filter((field) => {
    const val = providerData[field];
    if (val === undefined || val === null) return false;
    if (typeof val === 'string') return val.trim().length > 0;
    if (Array.isArray(val)) return val.length > 0;
    if (typeof val === 'object') return Object.keys(val).length > 0;
    return Boolean(val);
  });
}

async function auditLegacyProviderDocs({
  db,
  projectId = 'demo-carajas360',
  dryRun = true,
  requirePrivateRecord = true,
  env = process.env,
  now = () => new Date().toISOString(),
}) {
  assertSafeTarget(projectId, env);
  const providers = await db.query('providers', () => true, { limit: 5000 });
  const report = {
    projectId,
    dryRun: Boolean(dryRun),
    scanned: providers.length,
    affectedCount: 0,
    sanitizedCount: 0,
    skippedWithoutPrivateRecord: 0,
    fieldCounts: Object.fromEntries(LEGACY_PUBLIC_FIELDS.map((f) => [f, 0])),
    items: [],
  };

  for (const doc of providers) {
    const found = detectLegacyFields(doc.data);
    if (!found.length) continue;
    report.affectedCount += 1;
    for (const f of found) report.fieldCounts[f] += 1;

    const priv = await db.get(`providerDocuments/${doc.id}`);
    const hasPrivateSubmission = Boolean(priv && priv.submissionId && priv.status);
    let action = 'inventory_only';

    if (!dryRun) {
      if (requirePrivateRecord && !hasPrivateSubmission) {
        action = 'skipped_missing_private_submission';
        report.skippedWithoutPrivateRecord += 1;
      } else {
        const patch = { legacyDocsSanitizedAt: now() };
        for (const f of found) patch[f] = null;
        await db.set(`providers/${doc.id}`, patch, { merge: true });
        action = 'sanitized_public_fields';
        report.sanitizedCount += 1;
      }
    }

    report.items.push({
      providerId: doc.id,
      legacyFieldCount: found.length,
      fields: found,
      hasPrivateSubmission,
      action,
    });
  }

  return report;
}

module.exports = {
  LEGACY_PUBLIC_FIELDS,
  assertSafeTarget,
  detectLegacyFields,
  auditLegacyProviderDocs,
};
