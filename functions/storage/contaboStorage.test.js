'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createContaboStorage, detectMagicMime, StorageError } = require('./contaboStorage');

const PNG_1PX_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR7sAAAAASUVORK5CYII=';
const PDF_MIN_B64 = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF').toString('base64');

function fakeDb(docs) {
  return {
    collection(col) {
      return {
        doc(id) {
          return {
            async get() {
              const key = `${col}/${id}`;
              return key in docs
                ? { exists: true, data: () => docs[key] }
                : { exists: false, data: () => undefined };
            },
          };
        },
      };
    },
  };
}

test('detectMagicMime valida PNG/JPEG/PDF e recusa HTML/script disfarçado', () => {
  assert.equal(detectMagicMime(Buffer.from(PNG_1PX_B64, 'base64')), 'image/png');
  assert.equal(detectMagicMime(Buffer.from(PDF_MIN_B64, 'base64')), 'application/pdf');
  assert.equal(detectMagicMime(Buffer.from('<script>alert(1)</script>')), null);
});

test('storage Contabo isola mídia privada de chat, bloqueia rota pública e valida assinatura HMAC', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'c360-storage-'));
  let now = 1798500000;
  try {
    const db = fakeDb({
      'chatRooms/cli1_prov1': { participants: ['cli1', 'prov1'] },
      'stores/loja1': { ownerId: 'emp1' },
      'orders/ord1': { clientId: 'cli1', providerId: 'prov1' },
    });
    const storage = createContaboStorage({
      storageRoot: tmp,
      signingSecret: 'segredo-contabo-homolog-32-chars-ok',
      db,
      nowSec: () => now,
    });

    // Terceiro não envia mídia em sala alheia
    await assert.rejects(
      () => storage.upload({
        uid: 'intruso',
        scope: 'chat_media',
        targetId: 'cli1_prov1',
        fileName: 'foto.png',
        base64: PNG_1PX_B64,
      }),
      (e) => e instanceof StorageError && e.status === 403,
    );

    // Participante envia PDF privado no chat
    const up = await storage.upload({
      uid: 'cli1',
      scope: 'chat_media',
      targetId: 'cli1_prov1',
      fileName: 'orcamento.pdf',
      base64: PDF_MIN_B64,
    });
    assert.equal(up.ok, true);
    assert.equal(up.visibility, 'private');
    assert.equal(up.mimeType, 'application/pdf');
    assert.ok(up.url.includes('/api/storage/private/chat_media/cli1_prov1/'));

    // Rota pública SEMPRE bloqueia chat_media
    await assert.rejects(
      () => storage.readPublic(up.path),
      (e) => e instanceof StorageError && e.status === 403,
    );

    // Terceiro autenticado não lê chat_media
    await assert.rejects(
      () => storage.readPrivate({ relPath: up.path, authUid: 'intruso' }),
      (e) => e instanceof StorageError && e.status === 403,
    );

    // Outro participante autenticado lê os bytes idênticos
    const readByProv = await storage.readPrivate({ relPath: up.path, authUid: 'prov1' });
    assert.deepEqual(readByProv.bytes, Buffer.from(PDF_MIN_B64, 'base64'));

    // URL assinada funciona dentro do TTL e expira após TTL
    const parsed = new URL('http://localhost' + up.url);
    const readBySig = await storage.readPrivate({
      relPath: up.path,
      queryUid: parsed.searchParams.get('uid'),
      exp: parsed.searchParams.get('exp'),
      sig: parsed.searchParams.get('sig'),
    });
    assert.deepEqual(readBySig.bytes, Buffer.from(PDF_MIN_B64, 'base64'));

    // Avança relógio além de 10 minutos -> assinatura expira (401)
    now += 700;
    await assert.rejects(
      () => storage.readPrivate({
        relPath: up.path,
        queryUid: parsed.searchParams.get('uid'),
        exp: parsed.searchParams.get('exp'),
        sig: parsed.searchParams.get('sig'),
      }),
      (e) => e instanceof StorageError && e.status === 401,
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('storage Contabo bloqueia documentos de identidade, scripts disfarçados, path traversal e dono incorreto de loja', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'c360-storage-sec-'));
  try {
    const db = fakeDb({
      'stores/loja1': { ownerId: 'emp1' },
    });
    const storage = createContaboStorage({
      storageRoot: tmp,
      signingSecret: 'segredo-contabo-homolog-32-chars-ok',
      db,
    });

    // Documento de identidade de prestador bloqueado (obrigatório usar submitProviderDocuments)
    await assert.rejects(
      () => storage.upload({
        uid: 'prov1',
        scope: 'providers',
        targetId: 'prov1',
        kind: 'document',
        fileName: 'rg.png',
        base64: PNG_1PX_B64,
      }),
      /submitProviderDocuments/,
    );

    // Script HTML disfarçado de .png é recusado pelos magic bytes
    await assert.rejects(
      () => storage.upload({
        uid: 'cli1',
        scope: 'users',
        targetId: 'cli1',
        kind: 'photo',
        fileName: 'xss.png',
        base64: Buffer.from('<html><script>alert(1)</script></html>').toString('base64'),
      }),
      /Assinatura binária/,
    );

    // Path traversal bloqueado
    await assert.rejects(
      () => storage.upload({
        uid: 'cli1',
        scope: 'users',
        targetId: '../etc',
        kind: 'photo',
        fileName: 'a.png',
        base64: PNG_1PX_B64,
      }),
      /targetId inválido/,
    );

    // Terceiro não altera logo de outra loja; dono consegue e leitura pública devolve imagem
    await assert.rejects(
      () => storage.upload({
        uid: 'intruso',
        scope: 'stores',
        targetId: 'loja1',
        kind: 'logo',
        fileName: 'logo.png',
        base64: PNG_1PX_B64,
      }),
      (e) => e instanceof StorageError && e.status === 403,
    );

    const logo = await storage.upload({
      uid: 'emp1',
      scope: 'stores',
      targetId: 'loja1',
      kind: 'logo',
      fileName: 'logo.png',
      base64: PNG_1PX_B64,
    });
    assert.equal(logo.visibility, 'public');
    const pub = await storage.readPublic(logo.path);
    assert.deepEqual(pub.bytes, Buffer.from(PNG_1PX_B64, 'base64'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
