#!/usr/bin/env bash
# Respeita limitação do Maven; não troca mirror/dependências ou ignora erros.
set -euo pipefail
log="$(mktemp)"
trap 'rm -f "$log"' EXIT
compile() {
  flutter build apk --debug --dart-define=APP_ENV=local --dart-define=USE_FIREBASE_EMULATOR=true --dart-define=MARKETPLACE_SIMULATION_ENABLED=true 2>&1 | tee "$log"
}
if compile; then exit 0; fi
if grep -Eiq 'status code 429|HTTP[^0-9]*429|429 Too Many Requests' "$log"; then
  echo "Maven limitou as requisições; aguardar 120 segundos antes de uma única nova tentativa."
  sleep 120
  compile
else
  echo "FAIL: erro sem HTTP 429; não repetir automaticamente."
  exit 1
fi
