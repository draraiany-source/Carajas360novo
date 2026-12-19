'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {safety}=require('./marketplace-callable-check');
const local={RUN_MARKETPLACE_CALLABLE:'1',GCLOUD_PROJECT:'demo-carajas360',GOOGLE_CLOUD_PROJECT:'demo-carajas360',
 FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9099',FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080',
 APP_ENV:'local',PAYMENTS_ENABLED:'false',AI_ENABLED:'false',PUSH_ENABLED:'false',MARKETPLACE_SIMULATION_ENABLED:'true'};
test('aceita exclusivamente configuração demo loopback',()=>assert.doesNotThrow(()=>safety(local)));
test('recusa sem opt-in e produção',()=>{for(const patch of [{RUN_MARKETPLACE_CALLABLE:undefined},{APP_ENV:'prod'},{GCLOUD_PROJECT:'oficial'}])assert.throws(()=>safety({...local,...patch}));});
test('recusa hosts fora do loopback',()=>{for(const patch of [{FIREBASE_AUTH_EMULATOR_HOST:'other:9099'},{FIRESTORE_EMULATOR_HOST:'other:8080'}])assert.throws(()=>safety({...local,...patch}));});
test('recusa pagamentos, IA ou push habilitados',()=>{for(const k of ['PAYMENTS_ENABLED','AI_ENABLED','PUSH_ENABLED'])assert.throws(()=>safety({...local,[k]:'true'}));});
test('recusa sem simulação e credenciais',()=>{for(const patch of [{MARKETPLACE_SIMULATION_ENABLED:'false'},{FIREBASE_TOKEN:'x'},{GOOGLE_APPLICATION_CREDENTIALS:'x'},{MERCADOPAGO_ACCESS_TOKEN:'x'},{OPENAI_API_KEY:'x'},{GEMINI_API_KEY:'x'},{FIREBASE_CONFIG:'{}'}])assert.throws(()=>safety({...local,...patch}));});
