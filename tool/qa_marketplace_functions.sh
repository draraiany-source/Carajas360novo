#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "${GITHUB_ACTIONS:-}" = true && "${RUNNER_OS:-}" = Linux ]] || { echo "BLOCKED: runner Linux obrigatório"; exit 2; }
for credential in GOOGLE_APPLICATION_CREDENTIALS FIREBASE_TOKEN MERCADOPAGO_ACCESS_TOKEN OPENAI_API_KEY GEMINI_API_KEY; do
  [[ -z "${!credential:-}" ]] || { echo "BLOCKED: credencial real presente"; exit 2; }
done
export CI=true APP_ENV=local PAYMENTS_ENABLED=false AI_ENABLED=false PUSH_ENABLED=false MARKETPLACE_SIMULATION_ENABLED=true
export GCLOUD_PROJECT=demo-carajas360 GOOGLE_CLOUD_PROJECT=demo-carajas360
unset FIREBASE_CONFIG
python3 - <<'PY'
import json,pathlib
assert json.loads(pathlib.Path('.firebaserc').read_text())['projects']['default']=='demo-carajas360'
PY
node --test functions/marketplace-callable-check.test.js functions/orderExpiry.test.js
npm --prefix functions ci --ignore-scripts --no-audit --no-fund
npm --prefix functions test
npx --yes --package firebase-tools@14.22.0 firebase emulators:exec --only auth,firestore,functions --project demo-carajas360 'env -u FIREBASE_CONFIG RUN_MARKETPLACE_CALLABLE=1 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node functions/marketplace-callable-check.js'
npx --yes --package firebase-tools@14.22.0 firebase emulators:exec --only auth,firestore --project demo-carajas360 'env -u FIREBASE_CONFIG RUN_CONTABO_BACKEND_QA=1 FUNCTIONS_EMULATOR=true AI_360_ENABLED=false FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node functions/contabo-backend-emulator-check.js'
