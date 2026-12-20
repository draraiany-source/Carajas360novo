#!/usr/bin/env bash
# Não modifica o checkout. Somente simulador macOS, sem assinatura ou deploy.
set -euo pipefail
cd "$(dirname "$0")/.."
root="$PWD"
[[ "$(uname -s)" = Darwin ]] || { echo "BLOCKED: macOS obrigatório"; exit 2; }
for cmd in git flutter xcodebuild python3; do
  command -v "$cmd" >/dev/null || { echo "BLOCKED: $cmd ausente"; exit 2; }
done
for credential in GOOGLE_APPLICATION_CREDENTIALS FIREBASE_TOKEN MERCADOPAGO_ACCESS_TOKEN OPENAI_API_KEY GEMINI_API_KEY; do
  [[ -z "${!credential:-}" ]] || { echo "BLOCKED: credencial real presente"; exit 2; }
done
export CI=true APP_ENV=local PAYMENTS_ENABLED=false AI_ENABLED=false PUSH_ENABLED=false
export GCLOUD_PROJECT=demo-carajas360 GOOGLE_CLOUD_PROJECT=demo-carajas360
unset FIREBASE_CONFIG
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/app"
git archive HEAD | tar -xf - -C "$tmp/app"
flutter create --no-pub --platforms=ios --org br.com --project-name servicoconecta "$tmp/template"
python3 "$root/tool/prepare_ios_qa.py" --app-copy "$tmp/app" --template "$tmp/template"
cd "$tmp/app"
flutter pub get --enforce-lockfile
flutter build ios --simulator --debug --no-codesign --dart-define=APP_ENV=local --dart-define=USE_FIREBASE_EMULATOR=true --dart-define=MARKETPLACE_SIMULATION_ENABLED=true
python3 - <<'PY2'
import pathlib, plistlib
p=pathlib.Path('build/ios/iphonesimulator/Runner.app/Info.plist')
d=plistlib.loads(p.read_bytes())
assert d['CFBundleIdentifier']=='br.com.servicoconecta.qa', d['CFBundleIdentifier']
assert d['CFBundleDisplayName']=='Carajás 360 QA'
assert not d.get('NSAppTransportSecurity', {}).get('NSAllowsArbitraryLoads', False)
print('PASS: build iOS simulador QA com ID separado, sem liberar tráfego arbitrário.')
PY2

# Ensaio de instalação/abertura do bundle recém-compilado. Nenhuma conta real.
if [[ -x /usr/libexec/java_home ]]; then
  JAVA_HOME="$(/usr/libexec/java_home -v 21)" || { echo "BLOCKED: Java 21 ausente"; exit 2; }
  export JAVA_HOME
  export PATH="$JAVA_HOME/bin:$PATH"
fi
npx --yes --package firebase-tools@14.22.0 firebase emulators:exec --only auth,firestore --project demo-carajas360 'bash tool/smoke_ios_launch.sh'
