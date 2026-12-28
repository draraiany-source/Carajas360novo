#!/usr/bin/env bash
# Backup e recuperação verificados com SHA-256 para Carajás 360 (homologação / emulador).
# Trava fail-closed: recusa operar em produção (carajas360-a17c5) sem confirmação explícita
# fora de scripts automatizados. Nunca apaga backups anteriores.

set -euo pipefail

ACTION="${1:-}"
TARGET_DIR="${2:-}"
PROJECT_ID="${GCLOUD_PROJECT:-demo-carajas360}"

if [[ -z "$ACTION" || -z "$TARGET_DIR" ]]; then
  echo "Uso: $0 <backup|restore|verify> <diretorio_destino_ou_arquivo_tar_gz>" >&2
  exit 2
fi

if [[ "$PROJECT_ID" == "carajas360-a17c5" && "${ALLOW_PROD_BACKUP_READ:-false}" != "true" ]]; then
  echo "BLOCKED: projeto oficial de produção bloqueado por padrão." >&2
  exit 2
fi

case "$ACTION" in
  backup)
    SRC_DIR="${BACKUP_SOURCE_DIR:-}"
    if [[ -z "$SRC_DIR" || ! -d "$SRC_DIR" ]]; then
      echo "BLOCKED: defina BACKUP_SOURCE_DIR com o diretório exportado (ex.: exportação Firestore/Auth)." >&2
      exit 2
    fi
    mkdir -p "$TARGET_DIR"
    STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
    ARCHIVE="${TARGET_DIR}/carajas360_${PROJECT_ID}_${STAMP}.tar.gz"
    tar -czf "$ARCHIVE" -C "$SRC_DIR" .
    sha256sum "$ARCHIVE" > "${ARCHIVE}.sha256"
    echo "PASS: backup criado em ${ARCHIVE}"
    cat "${ARCHIVE}.sha256"
    ;;
  verify)
    if [[ ! -f "$TARGET_DIR" || ! -f "${TARGET_DIR}.sha256" ]]; then
      echo "FAIL: arquivo de backup ou checksum ausente: $TARGET_DIR" >&2
      exit 1
    fi
    sha256sum -c "${TARGET_DIR}.sha256"
    tar -tzf "$TARGET_DIR" >/dev/null
    echo "PASS: integridade SHA-256 e estrutura tar.gz verificadas."
    ;;
  restore)
    DEST_DIR="${RESTORE_DEST_DIR:-}"
    if [[ -z "$DEST_DIR" ]]; then
      echo "BLOCKED: defina RESTORE_DEST_DIR com diretório isolado de recuperação." >&2
      exit 2
    fi
    if [[ ! -f "$TARGET_DIR" || ! -f "${TARGET_DIR}.sha256" ]]; then
      echo "FAIL: backup ou checksum ausente: $TARGET_DIR" >&2
      exit 1
    fi
    sha256sum -c "${TARGET_DIR}.sha256"
    mkdir -p "$DEST_DIR"
    tar -xzf "$TARGET_DIR" -C "$DEST_DIR"
    echo "PASS: backup restaurado e verificado em ${DEST_DIR}"
    ;;
  *)
    echo "Ação inválida: $ACTION (use backup, verify ou restore)" >&2
    exit 2
    ;;
esac
