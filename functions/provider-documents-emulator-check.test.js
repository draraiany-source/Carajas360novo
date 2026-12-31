'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {safety}=require('./provider-documents-emulator-check');
const env={RUN_PROVIDER_DOCS_QA:'1',APP_ENV:'local',GCLOUD_PROJECT:'demo-carajas360',
 GOOGLE_CLOUD_PROJECT:'demo-carajas360',FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9099',
 FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080',FIREBASE_STORAGE_EMULATOR_HOST:'127.0.0.1:9199',
 PAYMENTS_ENABLED:'false',AI_ENABLED:'false',PUSH_ENABLED:'false'};
test('permite somente configuração demo explícita',()=>assert.doesNotThrow(()=>safety(env)));
test('recusa qualquer projeto, host ou habilitação divergente',()=>{
 for(const k of Object.keys(env))assert.throws(()=>safety({...env,[k]:'outro'}),new RegExp(k));
});
test('recusa credenciais ou configuração real',()=>{
 for(const k of ['FIREBASE_CONFIG','FIREBASE_TOKEN','GOOGLE_APPLICATION_CREDENTIALS','MERCADOPAGO_ACCESS_TOKEN','OPENAI_API_KEY','GEMINI_API_KEY'])
  assert.throws(()=>safety({...env,[k]:'fixture'}),new RegExp(k));
});
