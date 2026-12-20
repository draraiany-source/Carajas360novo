'use strict';

const PROD_PROJECT = 'carajas360-a17c5';
const DEMO_PROJECT = 'demo-carajas360';

function projectId(env) {
  let configProject = '';
  if (env.FIREBASE_CONFIG) {
    try { configProject = JSON.parse(env.FIREBASE_CONFIG).projectId || ''; }
    catch (_) { return ''; }
  }
  const projects = [env.GCLOUD_PROJECT, env.GOOGLE_CLOUD_PROJECT, configProject].filter(Boolean);
  return projects.length && projects.every(p => p === projects[0]) ? projects[0] : '';
}

function realIntegrationsAllowed(env) {
  return env.APP_ENV === 'prod' &&
    projectId(env) === PROD_PROJECT &&
    env.FUNCTIONS_EMULATOR !== 'true' &&
    !env.FIRESTORE_EMULATOR_HOST &&
    !env.FIREBASE_AUTH_EMULATOR_HOST &&
    !env.FIREBASE_STORAGE_EMULATOR_HOST &&
    !env.STORAGE_EMULATOR_HOST;
}

function realPushEnabled(env) {
  return realIntegrationsAllowed(env) && env.PUSH_ENABLED === 'true';
}

function realPaymentsEnabled(env) {
  return realIntegrationsAllowed(env) && env.PAYMENTS_ENABLED === 'true';
}

// A simulação financeira só existe nos emuladores locais do projeto demo.
function marketplaceSimulationEnabled(env) {
  try { assertSeedEnvironment(env); } catch (_) { return false; }
  return env.APP_ENV === 'local' &&
    env.MARKETPLACE_SIMULATION_ENABLED === 'true' &&
    env.FUNCTIONS_EMULATOR === 'true' &&
    projectId(env) === DEMO_PROJECT &&
    ['127.0.0.1:8080', 'localhost:8080', '[::1]:8080'].includes(env.FIRESTORE_EMULATOR_HOST) &&
    ['127.0.0.1:9099', 'localhost:9099', '[::1]:9099'].includes(env.FIREBASE_AUTH_EMULATOR_HOST) &&
    env.PAYMENTS_ENABLED !== 'true';
}

function aiEnvironment(env) {
  const allowed = realIntegrationsAllowed(env) && env.AI_ENABLED === 'true';
  return Object.fromEntries(
    ['GEMINI_API_KEY', 'OPENAI_API_KEY', 'OPENAI_BASE_URL', 'ANTHROPIC_API_KEY']
      .map(key => [key, allowed ? env[key] || '' : ''])
  );
}

function assertSeedEnvironment(env) {
  // O projeto demo é inexistente na nuvem; não herda o ID de um Firebase real.
  const host = env.FIRESTORE_EMULATOR_HOST || '';
  if (!['127.0.0.1:8080', 'localhost:8080', '[::1]:8080'].includes(host))
    throw new Error('Semente recusada: Firestore emulador local na porta 8080 obrigatório.');
  if (env.FIREBASE_CONFIG) {
    let config;
    try { config = JSON.parse(env.FIREBASE_CONFIG); }
    catch (_) { throw new Error('Semente recusada: FIREBASE_CONFIG inválido.'); }
    if (!config || typeof config !== 'object' || config.projectId !== DEMO_PROJECT)
      throw new Error('Semente recusada: configuração Firebase não é demo.');
  }
  for (const id of [env.GCLOUD_PROJECT, env.GOOGLE_CLOUD_PROJECT]) {
    if (id && id !== DEMO_PROJECT) throw new Error('Semente recusada: projeto não é demo.');
  }
  return DEMO_PROJECT;
}

module.exports = { PROD_PROJECT, DEMO_PROJECT, projectId, realIntegrationsAllowed, realPaymentsEnabled, realPushEnabled, marketplaceSimulationEnabled, aiEnvironment, assertSeedEnvironment };
