#!/usr/bin/env bash
# Gera os entregáveis individuais de homologação do Carajás 360 (para entrega ao Theo e Google Drive):
#   1. Pacote definitivo Contabo/Coolify (tar.gz + .sha256)
#   2. Código-fonte limpo separado (tar.gz + .sha256)
#   3. Manual consolidado separado (Contabo + Firebase Homolog + Reversão + iPhone + Lojas Android/iOS)
#   4. Pacote de evidências QA separado (capturas PNG + Matriz 360 Control + checklist) (tar.gz + .sha256)
#   5. APK Android QA separado + .sha256 (quando disponível em dist/apk ou argumento --apk)

set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT_DIR="${1:-$ROOT/dist/entregaveis}"
SCREENSHOTS_DIR="${SCREENSHOTS_DIR:-}"
APK_PATH="${APK_PATH:-$ROOT/dist/apk/carajas360-homolog-qa-android.apk}"

mkdir -p "$OUT_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
SHA_SHORT="$(git -C "$ROOT" rev-parse --short HEAD)"

# 1. Pacote definitivo Contabo/Coolify (reusa build-contabo-package.sh)
bash "$ROOT/deploy/build-contabo-package.sh" "$ROOT/dist"
cp -L "$ROOT/dist/carajas360-homolog-contabo-latest.tar.gz" "$OUT_DIR/carajas360-homolog-contabo-latest.tar.gz"
(cd "$OUT_DIR" && sha256sum carajas360-homolog-contabo-latest.tar.gz > carajas360-homolog-contabo-latest.tar.gz.sha256)

# 2. Código-fonte limpo separado
SRC_FILE="carajas360-codigo-fonte-${SHA_SHORT}.tar.gz"
git -C "$ROOT" archive --format=tar.gz --prefix="carajas360-source-${SHA_SHORT}/" HEAD > "$OUT_DIR/$SRC_FILE"
cp "$OUT_DIR/$SRC_FILE" "$OUT_DIR/carajas360-codigo-fonte-latest.tar.gz"
(cd "$OUT_DIR" && sha256sum "$SRC_FILE" > "${SRC_FILE}.sha256" && sha256sum carajas360-codigo-fonte-latest.tar.gz > carajas360-codigo-fonte-latest.tar.gz.sha256)

# 3. Manual consolidado separado (Arquitetura Sem Blaze + Instalação Contabo + Theo Handoff + iPhone + Publicação Lojas)
MANUAL="$OUT_DIR/carajas360-manual-instalacao-reversao-e-lojas.md"
{
  echo "# Pacote de Manuais — Carajás 360 | Grupo 360 Tech (${SHA_SHORT} · ${STAMP})"
  echo ""
  cat "$ROOT/deploy/ARQUITETURA_SEM_BLAZE_CONTABO.md"
  echo -e "\n---\n"
  cat "$ROOT/deploy/CONTABO_THEO_HANDOFF.md"
  echo -e "\n---\n"
  cat "$ROOT/deploy/PROCEDIMENTO_INSTALACAO_E_REVERSAO.md"
  echo -e "\n---\n"
  cat "$ROOT/deploy/HOMOLOGACAO_IPHONE_CHECKLIST.md"
  echo -e "\n---\n"
  cat "$ROOT/deploy/PUBLICACAO_LOJAS_ANDROID_IOS.md"
} > "$MANUAL"
(cd "$OUT_DIR" && sha256sum "$(basename "$MANUAL")" > "$(basename "$MANUAL").sha256")

# 4. Evidências QA separadas (Matriz 360 Control + capturas PNG + checklist + env template)
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
EV_ROOT="$STAGE/carajas360-evidencias-${SHA_SHORT}"
mkdir -p "$EV_ROOT/screenshots"
cp "$ROOT/deploy/MATRIZ_GRUPO360_360CONTROL.json" "$EV_ROOT/"
cp "$ROOT/deploy/HOMOLOGACAO_IPHONE_CHECKLIST.md" "$EV_ROOT/"
cp "$ROOT/deploy/CONTABO_THEO_HANDOFF.md" "$EV_ROOT/"
cp "$ROOT/deploy/ARQUITETURA_SEM_BLAZE_CONTABO.md" "$EV_ROOT/"
cp "$ROOT/deploy/env.homolog.example" "$EV_ROOT/"
if [[ -n "$SCREENSHOTS_DIR" && -d "$SCREENSHOTS_DIR" ]]; then
  cp -a "$SCREENSHOTS_DIR"/*.png "$EV_ROOT/screenshots/" 2>/dev/null || true
fi
EV_FILE="carajas360-evidencias-qa-${SHA_SHORT}.tar.gz"
tar -czf "$OUT_DIR/$EV_FILE" -C "$STAGE" "carajas360-evidencias-${SHA_SHORT}"
cp "$OUT_DIR/$EV_FILE" "$OUT_DIR/carajas360-evidencias-qa-latest.tar.gz"
(cd "$OUT_DIR" && sha256sum "$EV_FILE" > "${EV_FILE}.sha256" && sha256sum carajas360-evidencias-qa-latest.tar.gz > carajas360-evidencias-qa-latest.tar.gz.sha256)

# 5. APK Android QA separado (quando disponível localmente ou baixado do GitHub Actions)
if [[ -f "$APK_PATH" ]]; then
  cp "$APK_PATH" "$OUT_DIR/carajas360-homolog-qa-android.apk"
  (cd "$OUT_DIR" && sha256sum carajas360-homolog-qa-android.apk > carajas360-homolog-qa-android.apk.sha256)
  echo "PASS: APK Android QA incluído separadamente em $OUT_DIR/carajas360-homolog-qa-android.apk"
else
  echo "INFO: APK não encontrado em $APK_PATH (baixe o artefato carajas360-android-qa-apk do GitHub Actions via gh run download)."
fi

# Manifesto geral de integridade
(
  cd "$OUT_DIR"
  find . -maxdepth 1 -type f ! -name 'SHA256SUMS.txt' ! -name '*.sha256' | sort | xargs sha256sum > SHA256SUMS.txt
  sha256sum -c SHA256SUMS.txt
)

echo "PASS: todos os entregáveis individuais gerados e verificados em $OUT_DIR"
ls -lh "$OUT_DIR"
