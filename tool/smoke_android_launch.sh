#!/usr/bin/env bash
# Ensaio de instalação e abertura exclusivamente no runner descartável.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ "${GITHUB_ACTIONS:-}" != true || "${RUNNER_OS:-}" != Linux || -z "${RUNNER_TEMP:-}" ]]; then
  echo "BLOCKED: somente runner Linux descartável"; exit 2
fi
[[ "${GCLOUD_PROJECT:-}" = demo-carajas360 && "${APP_ENV:-}" = local &&
   "${PAYMENTS_ENABLED:-}" = false && "${AI_ENABLED:-}" = false &&
   "${PUSH_ENABLED:-}" = false ]] || { echo "BLOCKED: ambiente demo não confirmado"; exit 2; }
for credential in GOOGLE_APPLICATION_CREDENTIALS FIREBASE_TOKEN MERCADOPAGO_ACCESS_TOKEN OPENAI_API_KEY GEMINI_API_KEY; do
  [[ -z "${!credential:-}" ]] || { echo "BLOCKED: credencial real presente"; exit 2; }
done
apk="$PWD/build/app/outputs/flutter-apk/app-debug.apk"
python3 tool/verify_android_apk.py "$apk"
python3 - <<'PY'
import socket
for port in (9099,8080):
    with socket.create_connection(('127.0.0.1',port),timeout=4): pass
print('PASS: Auth/Firestore emulados respondendo.')
PY
sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
[[ -n "$sdk" && -d "$sdk" ]] || { echo "BLOCKED: SDK Android ausente"; exit 2; }
manager="$sdk/cmdline-tools/latest/bin/sdkmanager"
avdmanager="$sdk/cmdline-tools/latest/bin/avdmanager"
adb="$sdk/platform-tools/adb"
emulator="$sdk/emulator/emulator"
for binary in "$manager" "$avdmanager" "$adb"; do
  [[ -x "$binary" ]] || { echo "BLOCKED: ferramenta ausente: $(basename "$binary")"; exit 2; }
done
# O runner pode trazer SDK e adb sem o pacote emulator.
if [[ ! -x "$emulator" ]]; then
  "$manager" --sdk_root="$sdk" --install emulator
fi
[[ -x "$emulator" ]] || { echo "BLOCKED: emulador não instalado"; exit 2; }
# Permissão restrita ao usuário do runner descartável, nunca em VPS.
if [[ -c /dev/kvm && ( ! -r /dev/kvm || ! -w /dev/kvm ) ]]; then
  sudo setfacl -m "u:$(id -un):rw" /dev/kvm
fi
[[ -r /dev/kvm && -w /dev/kvm ]] || { echo "BLOCKED: KVM sem acesso no runner"; exit 2; }
"$emulator" -accel-check
"$adb" start-server
[[ -z "$("$adb" devices | sed '1d' | sed '/^[[:space:]]*$/d')" ]] || { echo "BLOCKED: dispositivo já conectado"; exit 2; }
tmp="$(mktemp -d "$RUNNER_TEMP/carajas-android-XXXXXX")"
export ANDROID_AVD_HOME="$tmp/avd"
mkdir -p "$ANDROID_AVD_HOME"
serial=emulator-5554
started=false
cleanup() {
  if [[ "$started" = true ]]; then
    "$adb" -s "$serial" emu kill >/dev/null 2>&1 || true
    for _ in {1..15}; do
      if ! pgrep -f 'emulator.*carajas_qa' >/dev/null 2>&1; then break; fi
      sleep 1
    done
  fi
  rm -rf "$tmp" || true
}
trap cleanup EXIT
image='system-images;android-35;google_apis;x86_64'
"$manager" --sdk_root="$sdk" --install "$image"
echo no | "$avdmanager" create avd --name carajas_qa --package "$image" --device pixel_6
"$emulator" -avd carajas_qa -port 5554 -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect > "$tmp/emulator.log" 2>&1 &
started=true
if ! timeout 150 "$adb" -s "$serial" wait-for-device; then tail -60 "$tmp/emulator.log"; exit 1; fi
booted=false
for _ in {1..90}; do
  if [[ "$("$adb" -s "$serial" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ]]; then booted=true; break; fi
  sleep 2
done
[[ "$booted" = true ]] || { tail -60 "$tmp/emulator.log"; echo "FAIL: Android não iniciou"; exit 1; }
"$adb" -s "$serial" shell input keyevent 82
"$adb" -s "$serial" install "$apk"
echo "PASS: APK QA instalado em Android API 35."
pkg=br.com.servicoconecta.qa
"$adb" -s "$serial" shell am start -W -n "$pkg/br.com.servicoconecta.MainActivity"
sleep 18
if ! "$adb" -s "$serial" shell pidof "$pkg" | grep -Eq '[0-9]'; then
  "$adb" -s "$serial" logcat -d -t 150 -s AndroidRuntime flutter || true
  echo "FAIL: app encerrou"; exit 1
fi
"$adb" -s "$serial" shell dumpsys activity activities | grep -E 'topResumedActivity|mResumedActivity' > "$tmp/resumed.txt" || true
grep -F "$pkg/" "$tmp/resumed.txt" || { echo "FAIL: app não está em primeiro plano"; exit 1; }
"$adb" -s "$serial" logcat -d -s flutter > "$tmp/flutter.log"
grep -Eq 'Firebase emuladores: Auth/Firestore em 10\.0\.2\.2 \(9099/8080\) · backend=(contabo|functions-emulator)' "$tmp/flutter.log" || { tail -40 "$tmp/flutter.log"; echo "FAIL: Firebase demo não inicializado"; exit 1; }
if grep -q 'Firebase nao configurado' "$tmp/flutter.log"; then echo "FAIL: fallback Firebase"; exit 1; fi
"$adb" -s "$serial" exec-out screencap -p > "$tmp/launch.png"
python3 - "$tmp/launch.png" <<'PY'
import hashlib,pathlib,struct,sys
b=pathlib.Path(sys.argv[1]).read_bytes()
assert b.startswith(b'\x89PNG\r\n\x1a\n') and len(b)>1024
w,h=struct.unpack('>II',b[16:24])
assert w>300 and h>300
print(f'PASS: captura Android {w}x{h}; sha256={hashlib.sha256(b).hexdigest()}')
PY
echo "PASS: instalação, primeiro plano e Firebase demo; sem validação de login, aparência ou aparelho físico."
