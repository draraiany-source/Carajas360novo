#!/usr/bin/env bash
# Ensaio de abertura do bundle QA no simulador descartável; não testa login.
set -euo pipefail
if [[ "${GITHUB_ACTIONS:-}" != true || "${RUNNER_OS:-}" != macOS || "$(uname -s)" != Darwin ]]; then
  echo "BLOCKED: somente runner macOS descartável"; exit 2
fi
[[ "${GCLOUD_PROJECT:-}" = demo-carajas360 && "${APP_ENV:-}" = local &&
   "${PAYMENTS_ENABLED:-}" = false && "${AI_ENABLED:-}" = false &&
   "${PUSH_ENABLED:-}" = false ]] || { echo "BLOCKED: ambiente demo não confirmado"; exit 2; }
bundle="$PWD/build/ios/iphonesimulator/Runner.app"
[[ -d "$bundle" ]] || { echo "BLOCKED: bundle ausente"; exit 2; }
# Os emuladores devem estar realmente respondendo antes do boot.
python3 - <<'PY'
import socket
for port in (9099,8080):
    with socket.create_connection(('127.0.0.1',port), timeout=4): pass
print('PASS: Auth/Firestore emulados acessíveis no loopback do runner.')
PY
device="$(xcrun simctl list devices available -j | python3 -c '
import json,sys
r=json.load(sys.stdin)["devices"]
for runtime,devices in sorted(r.items(),reverse=True):
    if ".iOS-" not in runtime: continue
    for d in devices:
        if d.get("isAvailable") and d.get("state")=="Shutdown" and d["name"].startswith("iPhone"):
            print(d["udid"]); sys.exit(0)
sys.exit("Nenhum simulador iPhone descartável disponível")
')"
[[ "$device" =~ ^[0-9A-Fa-f-]{36}$ ]] || exit 2
shot="$(mktemp -d)"
cleanup() {
  xcrun simctl terminate "$device" br.com.servicoconecta.qa >/dev/null 2>&1 || true
  xcrun simctl shutdown "$device" >/dev/null 2>&1 || true
  rm -rf "$shot"
}
trap cleanup EXIT
xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" "$bundle"
echo "PASS: bundle QA instalado no simulador."
result="$(xcrun simctl launch "$device" br.com.servicoconecta.qa)"
echo "$result"
pid="${result##*: }"
[[ "$pid" =~ ^[0-9]+$ ]] || { echo "FAIL: PID inválido"; exit 1; }
sleep 15
if ! kill -0 "$pid"; then
  echo "FAIL: app encerrou após abertura; diagnóstico do simulador demo:"
  xcrun simctl spawn "$device" log show --last 4m --style compact --predicate 'process == "Runner" OR (process == "SpringBoard" AND eventMessage CONTAINS "br.com.servicoconecta.qa")' 2>&1 | tail -100 || true
  find "$HOME/Library/Logs/DiagnosticReports" -type f -name 'Runner*.ips' -mmin -10 -print -exec head -c 14000 {} \; 2>/dev/null || true
  exit 1
fi
ps -p "$pid" -o comm= | grep -q '/Runner.app/Runner' || { echo "FAIL: processo não confirmado como Runner"; exit 1; }
xcrun simctl io "$device" screenshot "$shot/launch.png"
python3 - "$shot/launch.png" <<'PY'
import hashlib,pathlib,struct,sys
b=pathlib.Path(sys.argv[1]).read_bytes()
assert b.startswith(b'\x89PNG\r\n\x1a\n') and len(b)>1024
w,h=struct.unpack('>II',b[16:24])
assert w>300 and h>300
print(f'PASS: captura de tela do simulador {w}x{h}; sha256={hashlib.sha256(b).hexdigest()}')
PY
echo "PASS: processo do app sobreviveu 15 segundos após abertura; sem validação visual, login ou aparelho físico."
