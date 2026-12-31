#!/usr/bin/env bash
# Navegador do runner público. Sem deploy, sem conta oficial, sem artefato.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "${GITHUB_ACTIONS:-}" = true && "${RUNNER_OS:-}" = Linux ]] || { echo "BLOCKED: runner Linux obrigatório"; exit 2; }
for credential in GOOGLE_APPLICATION_CREDENTIALS FIREBASE_TOKEN MERCADOPAGO_ACCESS_TOKEN OPENAI_API_KEY GEMINI_API_KEY; do
  [[ -z "${!credential:-}" ]] || { echo "BLOCKED: credencial real presente"; exit 2; }
done
export CI=true APP_ENV=local PAYMENTS_ENABLED=false AI_ENABLED=false PUSH_ENABLED=false
export GCLOUD_PROJECT=demo-carajas360 GOOGLE_CLOUD_PROJECT=demo-carajas360 MARKETPLACE_SIMULATION_ENABLED=true
unset FIREBASE_CONFIG
driver="$(command -v chromedriver || true)"
if [[ -z "$driver" && -n "${CHROMEWEBDRIVER:-}" && -x "$CHROMEWEBDRIVER/chromedriver" ]]; then driver="$CHROMEWEBDRIVER/chromedriver"; fi
[[ -n "$driver" && -x "$driver" ]] || { echo "BLOCKED: ChromeDriver ausente"; exit 2; }
command -v google-chrome >/dev/null || { echo "BLOCKED: Chrome ausente"; exit 2; }
chrome_version="$(google-chrome --version)"
driver_version="$("$driver" --version)"
echo "$chrome_version"; echo "$driver_version"
[[ "$(grep -oE '[0-9]+' <<< "$chrome_version" | head -1)" = "$(grep -oE '[0-9]+' <<< "$driver_version" | head -1)" ]] || { echo "BLOCKED: ChromeDriver incompatível"; exit 2; }
flutter pub get --enforce-lockfile
npm --prefix functions ci --ignore-scripts --no-audit --no-fund
tmp="$(mktemp -d)"
"$driver" --port=4444 > "$tmp/chromedriver.log" 2>&1 &
pid=$!
cleanup() { kill "$pid" 2>/dev/null || true; rm -rf "$tmp"; }
trap cleanup EXIT
ready=false
for attempt in {1..20}; do
  if curl -fsS http://127.0.0.1:4444/status | python3 -c 'import json,sys; assert json.load(sys.stdin)["value"]["ready"]' 2>/dev/null; then ready=true; break; fi
  sleep 1
done
[[ "$ready" = true ]] || { echo "BLOCKED: ChromeDriver não iniciou"; exit 1; }
npx --yes --package firebase-tools@14.22.0 firebase emulators:exec --only auth,firestore,functions --project demo-carajas360 'flutter drive -d web-server --browser-name=chrome --headless --driver=test_driver/carajas_integration_driver.dart --target=integration_test/carajas_marketplace_browser_test.dart --dart-define=APP_ENV=local --dart-define=USE_FIREBASE_EMULATOR=true --dart-define=MARKETPLACE_SIMULATION_ENABLED=true'
