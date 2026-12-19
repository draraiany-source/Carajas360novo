#!/usr/bin/env bash
# Somente ensaio local descartável. Não instala em VPS, não faz deploy.
set -euo pipefail
cd "$(dirname "$0")/.."
for sdk in node npm python3 flutter java; do
  command -v "$sdk" >/dev/null || { echo "BLOCKED: SDK ausente: $sdk"; exit 2; }
done
if [[ -n "${GOOGLE_APPLICATION_CREDENTIALS:-}" || -n "${FIREBASE_TOKEN:-}" ||
      -n "${MERCADOPAGO_ACCESS_TOKEN:-}" || -n "${OPENAI_API_KEY:-}" ||
      -n "${GEMINI_API_KEY:-}" ]]; then
  echo "BLOCKED: credencial real encontrada; use ambiente descartável sem segredos."; exit 2
fi
export CI=true APP_ENV=local PAYMENTS_ENABLED=false AI_ENABLED=false PUSH_ENABLED=false
export GCLOUD_PROJECT=demo-carajas360 GOOGLE_CLOUD_PROJECT=demo-carajas360
unset FIREBASE_CONFIG
python3 - <<'PY'
import json, pathlib
root=pathlib.Path('.')
assert json.loads((root/'.firebaserc').read_text())['projects']['default']=='demo-carajas360'
assert 'demo-carajas360' in (root/'lib/firebase_options.dart').read_text()
assert 'carajas360-a17c5' not in (root/'lib/firebase_options.dart').read_text()
for f in ['android/app/google-services.json','android/app/src/debug/google-services.json']:
    assert json.loads((root/f).read_text())['project_info']['project_id']=='demo-carajas360'
print('PASS: configurações Firebase versionadas = demo.')
PY
failures=0
run_check() {
  local label="$1"; shift
  echo "::group::$label"
  if "$@"; then echo "PASS: $label"; else echo "FAIL: $label"; failures=$((failures+1)); fi
  echo "::endgroup::"
}
flutter --version
node --version
java -version
# A matriz estática contém bloqueio iOS conhecido; não impede testes Android/web.
run_check "Preflight estático (inclui iOS)" python3 tool/preflight_homologacao.py
run_check "Testes Node" npm --prefix functions test
run_check "Matriz Auth/Firestore emuladores" npx --yes --package firebase-tools@14.22.0 firebase emulators:exec --only auth,firestore --project demo-carajas360 'env -u FIREBASE_CONFIG RUN_RULES_EMULATOR=1 FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 GCLOUD_PROJECT=demo-carajas360 node functions/rules-emulator-check.js'
if flutter pub get --enforce-lockfile; then
  run_check "Flutter analyze (erros)" flutter analyze --no-fatal-infos --no-fatal-warnings
  run_check "Flutter test com emuladores" npx --yes --package firebase-tools@14.22.0 firebase emulators:exec --only auth,firestore --project demo-carajas360 'env -u FIREBASE_CONFIG RUN_AUTH_FLOW_EMULATOR=1 FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 GCLOUD_PROJECT=demo-carajas360 flutter test'
  run_check "Web debug demo" flutter build web --debug --dart-define=APP_ENV=local --dart-define=USE_FIREBASE_EMULATOR=true --dart-define=MARKETPLACE_SIMULATION_ENABLED=true
  if [[ -d build/web ]]; then
    run_check "Manifesto e bootstrap web" bash -c 'test -s build/web/manifest.json && test -s build/web/flutter_bootstrap.js && test -s build/web/index.html'
  fi
  run_check "APK debug QA" flutter build apk --debug --dart-define=APP_ENV=local --dart-define=USE_FIREBASE_EMULATOR=true --dart-define=MARKETPLACE_SIMULATION_ENABLED=true
  if [[ -f build/app/outputs/flutter-apk/app-debug.apk ]]; then
    sha256sum build/app/outputs/flutter-apk/app-debug.apk
    if command -v apkanalyzer >/dev/null; then
      run_check "ID APK QA" bash -c 'test "$(apkanalyzer manifest application-id build/app/outputs/flutter-apk/app-debug.apk)" = br.com.servicoconecta.qa'
    else
      echo "BLOCKED: apkanalyzer ausente, ID do APK não verificado"; failures=$((failures+1))
    fi
  fi
else
  echo 'BLOCKED: pub get com lock falhou; Flutter analyze/test/build não executados.'
  failures=$((failures+1))
fi
echo "TOTAL etapas falhas/bloqueadas: $failures"
[[ "$failures" -eq 0 ]]
