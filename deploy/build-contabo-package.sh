#!/usr/bin/env bash
# Empacota o pacote definitivo de homologação Carajás 360 para entrega ao Theo (VPS Contabo / Coolify).
# Gera tar.gz + manifesto SHA-256 de todos os arquivos + checksum do arquivo final.
# Não inclui segredos, chaves reais, nem altera produção.

set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT_DIR="${1:-$ROOT/dist}"
mkdir -p "$OUT_DIR"

if [[ ! -f "$ROOT/build/web/main.dart.js" || ! -f "$ROOT/build/web/manifest.json" ]]; then
  echo "FAIL: build/web ausente. Execute flutter build web --release antes." >&2
  exit 1
fi

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

PKG_ROOT="$STAGE/carajas360-homolog-contabo"
mkdir -p "$PKG_ROOT/deploy" "$PKG_ROOT/build/web" "$PKG_ROOT/firebase" "$PKG_ROOT/source"

cp -a "$ROOT/build/web/." "$PKG_ROOT/build/web/"
cp -a "$ROOT/deploy/." "$PKG_ROOT/deploy/"
cp "$ROOT/firestore.rules" "$ROOT/firestore.indexes.json" "$ROOT/storage.rules" "$ROOT/firebase.json" "$PKG_ROOT/firebase/"
git -C "$ROOT" archive --format=tar.gz --prefix=carajas360-source/ HEAD > "$PKG_ROOT/source/carajas360-source.tar.gz"

# Manifesto de integridade por arquivo
(
  cd "$PKG_ROOT"
  find . -type f ! -name 'SHA256SUMS.txt' | sort | xargs sha256sum > SHA256SUMS.txt
)

ARCHIVE="$OUT_DIR/carajas360-homolog-contabo-${STAMP}.tar.gz"
tar -czf "$ARCHIVE" -C "$STAGE" carajas360-homolog-contabo
sha256sum "$ARCHIVE" > "${ARCHIVE}.sha256"
ln -sf "$(basename "$ARCHIVE")" "$OUT_DIR/carajas360-homolog-contabo-latest.tar.gz"
ln -sf "$(basename "${ARCHIVE}.sha256")" "$OUT_DIR/carajas360-homolog-contabo-latest.tar.gz.sha256"

# Verificação imediata do pacote gerado
sha256sum -c "${ARCHIVE}.sha256"
tar -tzf "$ARCHIVE" >/dev/null
echo "PASS: pacote definitivo gerado em $ARCHIVE"
ls -lh "$ARCHIVE" "${ARCHIVE}.sha256"
