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
# O iOS tem workflow separado em macOS. A matriz completa continua disponível.
run_check "Preflight estático Android/web" python3 tool/preflight_homologacao.py --android-web-only
run_check "Teste da preparação NDK" python3 tool/test_prepare_android_sdk_ci.py
run_check "Teste do verificador de APK" python3 tool/test_verify_android_apk.py
run_check "Testes Node" npm --prefix functions test
run_check "Matriz Auth/Firestore emuladores" npx --yes --package firebase-tools@14.22.0 firebase emulators:exec --only auth,firestore --project demo-carajas360 'env -u FIREBASE_CONFIG RUN_RULES_EMULATOR=1 FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 GCLOUD_PROJECT=demo-carajas360 node functions/rules-emulator-check.js'
if flutter pub get --enforce-lockfile; then
  run_check "Flutter analyze (erros)" flutter analyze --no-fatal-infos --no-fatal-warnings
  run_check "Flutter test com emuladores" npx --yes --package firebase-tools@14.22.0 firebase emulators:exec --only auth,firestore --project demo-carajas360 'env -u FIREBASE_CONFIG RUN_AUTH_FLOW_EMULATOR=1 FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 GCLOUD_PROJECT=demo-carajas360 flutter test'
  run_check "Web debug demo" flutter build web --debug --dart-define=APP_ENV=local --dart-define=USE_FIREBASE_EMULATOR=true --dart-define=MARKETPLACE_SIMULATION_ENABLED=true
  if [[ -d build/web ]]; then
    run_check "Manifesto e bootstrap web" bash -c 'test -s build/web/manifest.json && test -s build/web/flutter_bootstrap.js && test -s build/web/index.html'
  fi
  before_sdk=$failures
  run_check "SDK NDK/CMake fixados" bash tool/prepare_android_sdk_ci.sh
  if [[ "$failures" -eq "$before_sdk" ]]; then
    run_check "APK debug QA" bash tool/build_android_qa.sh
    if [[ -f build/app/outputs/flutter-apk/app-debug.apk ]]; then
      sha256sum build/app/outputs/flutter-apk/app-debug.apk
      run_check "Manifesto compilado APK QA" python3 tool/verify_android_apk.py build/app/outputs/flutter-apk/app-debug.apk
      if [[ "$failures" -eq 0 ]]; then
        run_check "Abertura APK no Android emulado" npx --yes --package firebase-tools@14.22.0 firebase emulators:exec --only auth,firestore --project demo-carajas360 'bash tool/smoke_android_launch.sh'
      fi
    else
      echo "BLOCKED: APK ausente; manifesto não inspecionado"; failures=$((failures+1))
    fi
  else
    echo "BLOCKED: NDK/CMake não confirmados; APK não compilado."
  fi
else
  echo 'BLOCKED: pub get com lock falhou; Flutter analyze/test/build não executados.'
  failures=$((failures+1))
fi
echo "TOTAL etapas falhas/bloqueadas: $failures"
[[ "$failures" -eq 0 ]]
