'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const p = require('./environmentPolicy');
const prod = {APP_ENV:'prod', GCLOUD_PROJECT:p.PROD_PROJECT, PAYMENTS_ENABLED:'true', AI_ENABLED:'true', GEMINI_API_KEY:'fake', OPENAI_API_KEY:'fake'};
test('produção explícita exige ID exato e opt-in de cada integração', () => {
  assert.equal(p.realPaymentsEnabled(prod), true);
  assert.equal(p.aiEnvironment(prod).GEMINI_API_KEY,'fake');
  assert.equal(p.realPaymentsEnabled({...prod,PAYMENTS_ENABLED:'false'}),false);
  assert.equal(p.aiEnvironment({...prod,AI_ENABLED:'false'}).OPENAI_API_KEY,'');
});
for (const [name, overrides] of [
  ['homologação', {APP_ENV:'homolog'}],
  ['ambiente ausente', {APP_ENV:undefined}],
  ['projeto de testes', {GCLOUD_PROJECT:'carajas-homolog'}],
  ['projeto ausente', {GCLOUD_PROJECT:undefined}],
  ['projetos contraditórios', {GOOGLE_CLOUD_PROJECT:'outro'}],
  ['Firebase config inválido', {FIREBASE_CONFIG:'not json'}],
  ['Functions emulator', {FUNCTIONS_EMULATOR:'true'}],
  ['Firestore emulator', {FIRESTORE_EMULATOR_HOST:'localhost:8080'}],
  ['Auth emulator', {FIREBASE_AUTH_EMULATOR_HOST:'localhost:9099'}],
  ['Storage emulator', {FIREBASE_STORAGE_EMULATOR_HOST:'localhost:9199'}],
]) test(name+' bloqueia pagamento e retira chaves de IA', () => {
  const env = {...prod,...overrides};
  assert.equal(p.realPaymentsEnabled(env),false);
  assert.ok(Object.values(p.aiEnvironment(env)).every(v=>v===''));
});
test('config Firebase oficial pode confirmar ID; divergência recusa', () => {
  assert.equal(p.projectId({FIREBASE_CONFIG:JSON.stringify({projectId:p.PROD_PROJECT})}),p.PROD_PROJECT);
  assert.equal(p.projectId({...prod,FIREBASE_CONFIG:JSON.stringify({projectId:'outro'})}),'');
});
test('semente aceita somente projeto demo e host local', () => {
  assert.equal(p.assertSeedEnvironment({FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080'}),p.DEMO_PROJECT);
  for(const env of [{},{FIRESTORE_EMULATOR_HOST:'remote:8080'},{FIRESTORE_EMULATOR_HOST:'localhost:8080',GCLOUD_PROJECT:p.PROD_PROJECT},
    {FIRESTORE_EMULATOR_HOST:'localhost:8080',FIREBASE_CONFIG:'{}'}]) assert.throws(()=>p.assertSeedEnvironment(env),/Semente recusada/);
});
test('processo de seed recusa produção antes de carregar Firebase SDK', () => {
  const r=spawnSync(process.execPath,['seed/homologacao.js'],{cwd:__dirname,env:{FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080',GCLOUD_PROJECT:p.PROD_PROJECT},encoding:'utf8'});
  assert.equal(r.status,1);
  assert.match(r.stderr,/Semente recusada: projeto não é demo/);
});

test('push real exige projeto oficial e opt-in independente', () => {
  assert.equal(p.realPushEnabled({...prod,PUSH_ENABLED:'true'}),true);
  assert.equal(p.realPushEnabled(prod),false);
  assert.equal(p.realPushEnabled({...prod,PUSH_ENABLED:'true',APP_ENV:'homolog'}),false);
  assert.equal(p.realPushEnabled({...prod,PUSH_ENABLED:'true',FUNCTIONS_EMULATOR:'true'}),false);
});
const {safety}=require('./rules-emulator-check');
const local = {RUN_RULES_EMULATOR:'1',FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080',FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9099',GCLOUD_PROJECT:p.DEMO_PROJECT};
test('matriz exige projeto demo e ambos os emuladores locais', () => {
  assert.doesNotThrow(()=>safety(local));
  for(const overrides of [{RUN_RULES_EMULATOR:'0'},{GCLOUD_PROJECT:p.PROD_PROJECT},{FIRESTORE_EMULATOR_HOST:'remote:8080'},{FIREBASE_AUTH_EMULATOR_HOST:undefined},{GOOGLE_CLOUD_PROJECT:p.PROD_PROJECT},{FIREBASE_CONFIG:'{}'}])
    assert.throws(()=>safety({...local,...overrides}),/Recusado/);
});
