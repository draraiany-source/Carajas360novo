'use strict';

/**
 * Armazenamento privado e persistente na VPS Contabo (substituto sem plano Blaze do Firebase Storage).
 *
 * Regras de segurança (paridade integral ou superior a storage.rules):
 * - Bloqueia path traversal e nomes inválidos.
 * - Valida tamanho máximo (8 MB imagens; 15 MB mídia/PDF/áudio) e assinatura binária (magic bytes).
 * - Escopos públicos (somente leitura direta de imagem): users/{uid}/photo, providers/{uid}/photo,
 *   stores/{storeId}/{logo|banner}, rentals/{rentalId}.
 * - Escopos estritamente privados (nunca públicos; exigem Bearer token ou URL assinada HMAC temporária):
 *   chat_media/{roomId}, orders/{orderId}, service-requests/{requestId}.
 * - Documentos de identidade de prestadores (provider-private / providers/{uid}/doc*) são RECUSADOS aqui
 *   e permanecem exclusivamente nas callables autenticadas submitProviderDocuments / readProviderDocument.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_MEDIA_BYTES = 15 * 1024 * 1024;
const DEFAULT_SIGN_TTL_SEC = 600; // 10 minutos

const PUBLIC_SCOPES = new Set(['users', 'providers', 'stores', 'rentals']);
const PRIVATE_SCOPES = new Set(['chat_media', 'orders', 'service-requests']);
const ALL_SCOPES = new Set([...PUBLIC_SCOPES, ...PRIVATE_SCOPES]);

const SAFE_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const SAFE_FILE_RE = /^[A-Za-z0-9._-]{1,120}$/;

const MIME_BY_EXT = Object.freeze({
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  pdf: 'application/pdf',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  mp4: 'audio/mp4',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
});

const IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif']);
const MEDIA_EXTS = new Set([...IMAGE_EXTS, 'pdf', 'm4a', 'aac', 'mp4', 'mp3', 'wav', 'ogg']);

class StorageError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function detectMagicMime(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
      buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) {
    return 'image/png';
  }
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'image/webp';
  }
  if (buf.length >= 6 && (buf.subarray(0, 6).toString('ascii') === 'GIF87a' ||
      buf.subarray(0, 6).toString('ascii') === 'GIF89a')) {
    return 'image/gif';
  }
  if (buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-') return 'application/pdf';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WAVE') {
    return 'audio/wav';
  }
  if (buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === 'OggS') return 'audio/ogg';
  if (buf.length >= 8 && buf.subarray(4, 8).toString('ascii') === 'ftyp') return 'audio/mp4';
  if (buf.length >= 3 && buf.subarray(0, 3).toString('ascii') === 'ID3') return 'audio/mpeg';
  if (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) return 'audio/mpeg';
  return null;
}

function sanitizeId(raw, label) {
  const s = String(raw || '').trim();
  if (!SAFE_ID_RE.test(s) || s.includes('..')) {
    throw new StorageError(400, 'invalid-argument', `${label} inválido.`);
  }
  return s;
}

function sanitizeExt(fileName) {
  const base = path.basename(String(fileName || ''));
  const ext = path.extname(base).replace(/^\./, '').toLowerCase();
  if (!ext || !MIME_BY_EXT[ext]) {
    throw new StorageError(400, 'invalid-argument', 'Extensão de arquivo não permitida.');
  }
  return ext;
}

function safeResolve(rootDir, relPath) {
  const normalizedRoot = path.resolve(rootDir);
  const full = path.resolve(normalizedRoot, relPath);
  if (full !== normalizedRoot && !full.startsWith(normalizedRoot + path.sep)) {
    throw new StorageError(400, 'invalid-argument', 'Caminho fora do volume autorizado.');
  }
  return full;
}

function createContaboStorage({
  storageRoot,
  signingSecret,
  db,
  isAdmin = async () => false,
  publicBasePath = '/api/storage',
  nowSec = () => Math.floor(Date.now() / 1000),
}) {
  if (!storageRoot) throw new Error('storageRoot obrigatório');
  const rootDir = path.resolve(storageRoot);
  fs.mkdirSync(rootDir, { recursive: true, mode: 0o750 });

  const secret = String(signingSecret || '').trim();
  if (secret.length < 16) {
    throw new Error('STORAGE_SIGNING_SECRET deve ter ao menos 16 caracteres.');
  }

  function signPayload(relPath, uid, exp) {
    return crypto
      .createHmac('sha256', secret)
      .update(`${relPath}|${uid}|${exp}`)
      .digest('hex');
  }

  function createSignedPrivateUrl(relPath, uid, ttlSec = DEFAULT_SIGN_TTL_SEC) {
    const exp = nowSec() + Math.min(Math.max(Number(ttlSec) || DEFAULT_SIGN_TTL_SEC, 60), 3600);
    const sig = signPayload(relPath, uid, exp);
    const encodedPath = relPath.split('/').map(encodeURIComponent).join('/');
    return `${publicBasePath}/private/${encodedPath}?uid=${encodeURIComponent(uid)}&exp=${exp}&sig=${sig}`;
  }

  function verifySignature(relPath, uid, exp, sig) {
    const expNum = Number(exp);
    if (!uid || !Number.isFinite(expNum) || expNum < nowSec()) return false;
    if (!sig || typeof sig !== 'string' || !/^[a-f0-9]{64}$/.test(sig)) return false;
    const expected = signPayload(relPath, uid, expNum);
    return crypto.timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(expected, 'hex'));
  }

  async function readDoc(collection, docId) {
    const snap = await db.collection(collection).doc(docId).get();
    return snap.exists ? snap.data() : null;
  }

  async function authorizeScope({ scope, targetId, kind, uid, mode }) {
    if (!uid) throw new StorageError(401, 'unauthenticated', 'Autenticação obrigatória.');
    if (!ALL_SCOPES.has(scope)) {
      throw new StorageError(403, 'permission-denied', 'Escopo de armazenamento não permitido.');
    }
    const adminUser = await isAdmin(uid);

    if (scope === 'users') {
      if (kind && kind !== 'photo') {
        throw new StorageError(403, 'permission-denied', 'Somente foto de perfil é permitida neste escopo.');
      }
      if (mode === 'write' && targetId !== uid && !adminUser) {
        throw new StorageError(403, 'permission-denied', 'Sem permissão para alterar foto de outro usuário.');
      }
      return { isPrivate: false, allowMedia: false, subPath: `users/${targetId}/photo` };
    }

    if (scope === 'providers') {
      if (kind !== 'photo') {
        throw new StorageError(
          403,
          'permission-denied',
          'Documentos de identidade devem usar exclusivamente o fluxo privado submitProviderDocuments.',
        );
      }
      if (mode === 'write' && targetId !== uid && !adminUser) {
        throw new StorageError(403, 'permission-denied', 'Sem permissão para alterar foto de outro prestador.');
      }
      return { isPrivate: false, allowMedia: false, subPath: `providers/${targetId}/photo` };
    }

    if (scope === 'stores') {
      const cleanKind = kind === 'banner' ? 'banner' : (kind === 'logo' ? 'logo' : '');
      if (!cleanKind) {
        throw new StorageError(400, 'invalid-argument', 'kind deve ser logo ou banner.');
      }
      if (mode === 'write' && !adminUser) {
        const store = await readDoc('stores', targetId);
        if (!store || store.ownerId !== uid) {
          throw new StorageError(403, 'permission-denied', 'Apenas o titular da loja pode enviar imagens.');
        }
      }
      return { isPrivate: false, allowMedia: false, subPath: `stores/${targetId}/${cleanKind}` };
    }

    if (scope === 'rentals') {
      if (mode === 'write' && !adminUser) {
        const rental = await readDoc('rentals', targetId);
        if (!rental || rental.ownerId !== uid) {
          throw new StorageError(403, 'permission-denied', 'Apenas o anunciante pode enviar fotos de locação.');
        }
      }
      return { isPrivate: false, allowMedia: false, subPath: `rentals/${targetId}` };
    }

    if (scope === 'chat_media') {
      const room = await readDoc('chatRooms', targetId);
      const participants = Array.isArray(room?.participants) ? room.participants : [];
      if (!participants.includes(uid)) {
        throw new StorageError(403, 'permission-denied', 'Apenas participantes da conversa acessam esta mídia.');
      }
      return { isPrivate: true, allowMedia: true, subPath: `chat_media/${targetId}` };
    }

    if (scope === 'orders') {
      const order = await readDoc('orders', targetId);
      const allowed = Boolean(order) && (order.clientId === uid || order.providerId === uid || adminUser);
      if (!allowed) {
        throw new StorageError(403, 'permission-denied', 'Apenas partes do pedido ou admin acessam anexos.');
      }
      return { isPrivate: true, allowMedia: true, subPath: `orders/${targetId}` };
    }

    if (scope === 'service-requests') {
      const reqDoc = await readDoc('resolveRequests', targetId);
      const sharedWith = Array.isArray(reqDoc?.sharedWith) ? reqDoc.sharedWith : [];
      const allowed = Boolean(reqDoc) && (reqDoc.clientId === uid || sharedWith.includes(uid) || adminUser);
      if (!allowed) {
        throw new StorageError(403, 'permission-denied', 'Sem permissão para esta solicitação.');
      }
      return { isPrivate: true, allowMedia: false, subPath: `service-requests/${targetId}` };
    }

    throw new StorageError(403, 'permission-denied', 'Escopo recusado.');
  }

  async function upload({ uid, scope, targetId, kind = '', fileName, base64 }) {
    const cleanScope = String(scope || '').trim();
    const cleanTarget = sanitizeId(targetId, 'targetId');
    const cleanKind = String(kind || '').trim();
    const ext = sanitizeExt(fileName);

    const policy = await authorizeScope({
      scope: cleanScope,
      targetId: cleanTarget,
      kind: cleanKind,
      uid,
      mode: 'write',
    });

    const allowedExts = policy.allowMedia ? MEDIA_EXTS : IMAGE_EXTS;
    if (!allowedExts.has(ext)) {
      throw new StorageError(400, 'invalid-argument', 'Tipo de arquivo não aceito neste escopo.');
    }

    if (typeof base64 !== 'string' || !base64.trim()) {
      throw new StorageError(400, 'invalid-argument', 'Conteúdo base64 obrigatório.');
    }
    const cleanB64 = base64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
    const buf = Buffer.from(cleanB64, 'base64');
    if (buf.length === 0) {
      throw new StorageError(400, 'invalid-argument', 'Arquivo vazio.');
    }
    const maxBytes = policy.allowMedia ? MAX_MEDIA_BYTES : MAX_IMAGE_BYTES;
    if (buf.length > maxBytes) {
      throw new StorageError(413, 'invalid-argument', `Arquivo excede o limite de ${Math.round(maxBytes / (1024 * 1024))} MB.`);
    }

    const detected = detectMagicMime(buf);
    if (!detected) {
      throw new StorageError(400, 'invalid-argument', 'Assinatura binária do arquivo inválida ou não suportada.');
    }
    if (!policy.allowMedia && !detected.startsWith('image/')) {
      throw new StorageError(400, 'invalid-argument', 'O conteúdo enviado não é uma imagem válida.');
    }

    const storedName = `${Date.now()}_${crypto.randomBytes(6).toString('hex')}.${ext}`;
    const relPath = `${policy.subPath}/${storedName}`;
    const destPath = safeResolve(rootDir, relPath);
    fs.mkdirSync(path.dirname(destPath), { recursive: true, mode: 0o750 });

    const tmpPath = `${destPath}.tmp_${crypto.randomBytes(4).toString('hex')}`;
    fs.writeFileSync(tmpPath, buf, { mode: 0o640 });
    fs.renameSync(tmpPath, destPath);

    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    const url = policy.isPrivate
      ? createSignedPrivateUrl(relPath, uid)
      : `${publicBasePath}/public/${relPath.split('/').map(encodeURIComponent).join('/')}`;

    return {
      ok: true,
      storage: 'contabo_persistent',
      visibility: policy.isPrivate ? 'private' : 'public',
      path: relPath,
      url,
      mimeType: detected,
      size: buf.length,
      sha256,
    };
  }

  function parseRelPath(relPath) {
    const clean = String(relPath || '').replace(/^\/+/, '');
    const parts = clean.split('/').filter(Boolean);
    if (parts.length < 3 || parts.length > 4) {
      throw new StorageError(400, 'invalid-argument', 'Caminho de arquivo inválido.');
    }
    const [scope, targetId] = parts;
    const fileName = parts[parts.length - 1];
    const kind = parts.length === 4 ? parts[2] : '';
    sanitizeId(targetId, 'targetId');
    if (!SAFE_FILE_RE.test(fileName) || fileName.includes('..')) {
      throw new StorageError(400, 'invalid-argument', 'Nome de arquivo inválido.');
    }
    return { scope, targetId, kind, fileName, clean };
  }

  async function signPrivatePath({ uid, relPath, ttlSec }) {
    const { scope, targetId, kind, clean } = parseRelPath(relPath);
    if (!PRIVATE_SCOPES.has(scope)) {
      throw new StorageError(400, 'invalid-argument', 'Apenas escopos privados usam assinatura temporária.');
    }
    await authorizeScope({ scope, targetId, kind, uid, mode: 'read' });
    const full = safeResolve(rootDir, clean);
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
      throw new StorageError(404, 'not-found', 'Arquivo não encontrado.');
    }
    return {
      ok: true,
      path: clean,
      url: createSignedPrivateUrl(clean, uid, ttlSec),
      expiresInSeconds: Math.min(Math.max(Number(ttlSec) || DEFAULT_SIGN_TTL_SEC, 60), 3600),
    };
  }

  async function readPublic(relPath) {
    const { scope, targetId, kind, fileName, clean } = parseRelPath(relPath);
    if (!PUBLIC_SCOPES.has(scope)) {
      throw new StorageError(403, 'permission-denied', 'Recurso privado não disponível em rota pública.');
    }
    if (scope === 'providers' && kind !== 'photo') {
      throw new StorageError(403, 'permission-denied', 'Documentos de prestador não são públicos.');
    }
    if (scope === 'users' && kind !== 'photo') {
      throw new StorageError(403, 'permission-denied', 'Acesso restrito.');
    }
    const full = safeResolve(rootDir, clean);
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
      throw new StorageError(404, 'not-found', 'Arquivo não encontrado.');
    }
    const ext = sanitizeExt(fileName);
    const bytes = fs.readFileSync(full);
    return {
      bytes,
      mimeType: MIME_BY_EXT[ext] || 'application/octet-stream',
      fileName,
      isPrivate: false,
    };
  }

  async function readPrivate({ relPath, authUid, queryUid, exp, sig }) {
    const { scope, targetId, kind, fileName, clean } = parseRelPath(relPath);
    if (!PRIVATE_SCOPES.has(scope)) {
      throw new StorageError(403, 'permission-denied', 'Escopo privado inválido.');
    }
    if (authUid) {
      await authorizeScope({ scope, targetId, kind, uid: authUid, mode: 'read' });
    } else if (verifySignature(clean, queryUid, exp, sig)) {
      await authorizeScope({ scope, targetId, kind, uid: queryUid, mode: 'read' });
    } else {
      throw new StorageError(401, 'unauthenticated', 'Acesso privado exige autenticação ou assinatura válida.');
    }
    const full = safeResolve(rootDir, clean);
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
      throw new StorageError(404, 'not-found', 'Arquivo não encontrado.');
    }
    const ext = sanitizeExt(fileName);
    const bytes = fs.readFileSync(full);
    return {
      bytes,
      mimeType: MIME_BY_EXT[ext] || 'application/octet-stream',
      fileName,
      isPrivate: true,
    };
  }

  return {
    rootDir,
    upload,
    signPrivatePath,
    readPublic,
    readPrivate,
    verifySignature,
  };
}

module.exports = {
  StorageError,
  detectMagicMime,
  createContaboStorage,
  PUBLIC_SCOPES,
  PRIVATE_SCOPES,
};
