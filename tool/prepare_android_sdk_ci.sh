#!/usr/bin/env bash
# Pré-instala exatamente as versões comprovadas no build 50549860137.
# Não executa em notebook, VPS ou ambiente com diretório SDK não autorizado.
set -euo pipefail
if [[ "${GITHUB_ACTIONS:-}" != true || "${RUNNER_OS:-}" != Linux || -z "${RUNNER_TEMP:-}" ]]; then
  echo "BLOCKED: preparação do SDK só no runner Linux descartável"; exit 2
fi
sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
if [[ -z "$sdk" || ! -d "$sdk" ]]; then echo "BLOCKED: SDK Android ausente"; exit 2; fi
ndk_version=28.2.13676358
cmake_version=3.22.1
manager="$sdk/cmdline-tools/latest/bin/sdkmanager"
[[ -x "$manager" ]] || { echo "BLOCKED: sdkmanager não encontrado"; exit 2; }
sdk_ok() {
  [[ -f "$sdk/ndk/$ndk_version/source.properties" &&
     -x "$sdk/ndk/$ndk_version/ndk-build" &&
     -x "$sdk/cmake/$cmake_version/bin/cmake" ]] &&
  grep -Eq "^[[:space:]]*Pkg.Revision[[:space:]]*=[[:space:]]*28\.2\.13676358[[:space:]]*$" "$sdk/ndk/$ndk_version/source.properties"
}
if sdk_ok; then echo "PASS: NDK e CMake já presentes"; exit 0; fi
for attempt in 1 2 3; do
  echo "Preparação SDK, tentativa $attempt/3"
  if "$manager" --sdk_root="$sdk" --install "ndk;$ndk_version" "cmake;$cmake_version" && sdk_ok; then
    echo "PASS: NDK $ndk_version e CMake $cmake_version verificados"
    exit 0
  fi
  # Nova instalação pelo gerenciador oficial; não remove SDK nem caches de terceiros.
  if [[ "$attempt" != 3 ]]; then sleep 12; fi
done
echo "FAIL: instalação de NDK/CMake não confirmada"; exit 1
