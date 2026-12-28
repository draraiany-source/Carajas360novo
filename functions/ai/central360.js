/**
 * Integração modular futura com a 360 AI — Central de IA do Grupo 360 Tech.
 *
 * REGRAS DE SEGURANÇA E GOVERNANÇA:
 * - Permanece DESATIVADA por padrão até autorização explícita
 *   (exige AI_360_ENABLED=true no ambiente E config/featureFlags.ai360Central===true).
 * - Nunca executa chamadas externas pagas ou gravações automáticas enquanto desativada.
 * - Módulos preparados para ativação progressiva sem retrabalho arquitetural.
 */

const MODULES = Object.freeze({
  automated_support: {
    id: 'automated_support',
    name: 'Atendimento automatizado',
    description: 'Triagem inicial de dúvidas de clientes, prestadores e empresas com encaminhamento humano.',
    requiresHumanConfirmation: false,
  },
  business_recommendation: {
    id: 'business_recommendation',
    name: 'Recomendação de empresas e serviços',
    description: 'Sugestão contextual baseada em categoria, localização e reputação real cadastrada.',
    requiresHumanConfirmation: false,
  },
  commercial_ad_creation: {
    id: 'commercial_ad_creation',
    name: 'Criação de anúncios comerciais',
    description: 'Rascunho assistido de ofertas, descrições e campanhas regionais sujeito à aprovação do anunciante.',
    requiresHumanConfirmation: true,
  },
  provider_assistance: {
    id: 'provider_assistance',
    name: 'Assistência aos prestadores',
    description: 'Apoio na organização de orçamentos, respostas rápidas e perfil profissional.',
    requiresHumanConfirmation: true,
  },
  regional_info_organization: {
    id: 'regional_info_organization',
    name: 'Organização de informações regionais',
    description: 'Estruturação de base de conhecimento e serviços da região de Carajás.',
    requiresHumanConfirmation: true,
  },
});

const MODULE_IDS = Object.freeze(Object.keys(MODULES));

function clip(value, max) {
  return String(value || '').trim().slice(0, max);
}

function isRealAiAuthorized(env = process.env, featureFlags = {}) {
  const envEnabled = String(env?.AI_360_ENABLED || '').toLowerCase() === 'true';
  const endpointConfigured = Boolean(clip(env?.AI_360_ENDPOINT, 300));
  const flagEnabled = featureFlags?.ai360Central === true;
  return envEnabled && endpointConfigured && flagEnabled;
}

function describeStatus({ env = process.env, featureFlags = {} } = {}) {
  const authorized = isRealAiAuthorized(env, featureFlags);
  return {
    hub: '360 AI | Grupo 360 Tech',
    enabled: authorized,
    status: authorized ? 'ativa' : 'desativada_aguardando_autorizacao',
    realInferenceDisabled: !authorized,
    modules: MODULE_IDS.map((id) => ({
      ...MODULES[id],
      enabled: authorized,
      status: authorized ? 'pronto' : 'em_espera',
    })),
  };
}

/**
 * Ponto único de despacho modular para a 360 AI.
 * Enquanto desativada, nunca aciona rede externa nem altera o banco.
 */
async function dispatchModule({
  moduleId,
  uid,
  payload = {},
  env = process.env,
  featureFlags = {},
  transport = null,
}) {
  if (!uid) {
    return { ok: false, code: 'unauthenticated', message: 'Autenticação obrigatória.' };
  }
  const cleanId = clip(moduleId, 60);
  if (!MODULES[cleanId]) {
    return {
      ok: false,
      code: 'invalid-argument',
      message: 'Módulo 360 AI não reconhecido.',
      allowedModules: MODULE_IDS,
    };
  }
  const authorized = isRealAiAuthorized(env, featureFlags);
  if (!authorized) {
    return {
      ok: false,
      available: false,
      code: 'ai_disabled',
      status: 'desativada_aguardando_autorizacao',
      module: MODULES[cleanId],
      message: 'A integração real com a 360 AI permanece desativada até autorização comercial.',
    };
  }
  if (typeof transport !== 'function') {
    return {
      ok: false,
      available: false,
      code: 'transport_not_configured',
      status: 'aguardando_conector',
      module: MODULES[cleanId],
      message: 'Conector da central 360 AI ainda não acoplado.',
    };
  }
  const response = await transport({
    moduleId: cleanId,
    uid,
    payload,
    endpoint: clip(env.AI_360_ENDPOINT, 300),
  });
  return {
    ok: true,
    available: true,
    status: 'executado',
    module: MODULES[cleanId],
    requiresHumanConfirmation: MODULES[cleanId].requiresHumanConfirmation,
    data: response,
  };
}

module.exports = {
  MODULES,
  MODULE_IDS,
  isRealAiAuthorized,
  describeStatus,
  dispatchModule,
};
