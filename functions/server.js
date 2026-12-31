'use strict';

/**
 * Carajás 360 — Backend Próprio Self-Hosted (Docker + Coolify na VPS Contabo)
 *
 * Elimina a dependência do plano Blaze do Firebase:
 * - Mantém Firebase Authentication e Cloud Firestore no plano Spark (gratuito).
 * - Executa TODAS as 61 callables de functions/index.js via HTTP autenticado (/api/fn/:name)
 *   verificando o Firebase ID Token real via firebase-admin.
 * - Substitui Firebase Storage por armazenamento privado e persistente em disco na Contabo (/api/storage/*).
 * - Executa rotinas agendadas (lembretesAgenda, cleanupOldOrders) sem Cloud Scheduler pago.
 * - Mantém pagamentos reais DESLIGADOS e 360 AI real DESATIVADA por padrão.
 */

const http = require('node:http');
const fs = require('node:fs');
const crypto = require('node:crypto');
const admin = require('firebase-admin');
const { FieldValue } = require('firebase-admin/firestore');
const { createContaboStorage, StorageError } = require('./storage/contaboStorage');

const DEFAULT_PORT = 8080;
const MAX_CALLABLE_BODY_BYTES = 12 * 1024 * 1024; // acomoda envio base64 de documentos privados
const MAX_STORAGE_BODY_BYTES = 22 * 1024 * 1024;  // acomoda mídia 15 MB em base64
const PRODUCTION_PROJECT = 'carajas360-a17c5';

const HTTP_STATUS_BY_CODE = Object.freeze({
  'ok': 200,
  'invalid-argument': 400,
  'failed-precondition': 400,
  'out-of-range': 400,
  'unauthenticated': 401,
  'permission-denied': 403,
  'not-found': 404,
  'already-exists': 409,
  'aborted': 409,
  'resource-exhausted': 429,
  'unimplemented': 501,
  'unavailable': 503,
  'internal': 500,
});

function loadServiceAccountFromEnv(env) {
  const filePath = String(env.FIREBASE_SERVICE_ACCOUNT_FILE || env.GOOGLE_APPLICATION_CREDENTIALS || '').trim();
  if (filePath && fs.existsSync(filePath)) {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  }
  const raw = String(env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) return null;
  if (raw.startsWith('{')) return JSON.parse(raw);
  return JSON.parse(Buffer.from(raw, 'base64').toString('utf8'));
}

function initFirebaseAdminForServer(env = process.env) {
  const appEnv = String(env.APP_ENV || 'local').trim();
  const sa = loadServiceAccountFromEnv(env);
  const projectId = String(env.GCLOUD_PROJECT || env.GOOGLE_CLOUD_PROJECT || sa?.project_id || '').trim();

  if (!projectId) {
    throw new Error('GCLOUD_PROJECT (ou service account com project_id) é obrigatório.');
  }
  if (appEnv === 'homolog' && projectId === PRODUCTION_PROJECT) {
    throw new Error('BLOCKED: APP_ENV=homolog não pode apontar para o projeto oficial de produção.');
  }
  if (appEnv === 'local' && projectId === PRODUCTION_PROJECT) {
    throw new Error('BLOCKED: APP_ENV=local não pode apontar para o projeto oficial de produção.');
  }

  env.GCLOUD_PROJECT = projectId;
  env.GOOGLE_CLOUD_PROJECT = projectId;

  if (!admin.apps.length) {
    if (sa) {
      admin.initializeApp({
        credential: admin.credential.cert(sa),
        projectId,
      });
    } else {
      admin.initializeApp({ projectId });
    }
  }
  return { projectId, appEnv, hasServiceAccount: Boolean(sa) };
}

function parseCorsOrigins(env) {
  const defaults = [
    'https://carajas360.grupo360tech.com.br',
    'https://hml.carajas360.grupo360tech.com.br',
  ];
  const extra = String(env.CORS_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const allowed = new Set([...defaults, ...extra]);
  if (String(env.APP_ENV || 'local') === 'local') {
    allowed.add('http://localhost:8080');
    allowed.add('http://localhost:8090');
    allowed.add('http://127.0.0.1:8080');
    allowed.add('http://127.0.0.1:8090');
  }
  return allowed;
}

function readJsonBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let aborted = false;
    req.on('data', (chunk) => {
      if (aborted) return;
      total += chunk.length;
      if (total > maxBytes) {
        aborted = true;
        reject(new StorageError(413, 'invalid-argument', 'Payload excede o tamanho máximo permitido.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (aborted) return;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new StorageError(400, 'invalid-argument', 'JSON inválido no corpo da requisição.'));
      }
    });
    req.on('error', (err) => {
      if (!aborted) reject(err);
    });
  });
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function normalizeErrorCode(err) {
  const raw = String(err?.code || 'internal').toLowerCase();
  if (raw in HTTP_STATUS_BY_CODE) return raw;
  return 'internal';
}

function toUpperStatus(code) {
  return String(code || 'internal').toUpperCase().replace(/-/g, '_');
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a || ''));
  const bb = Buffer.from(String(b || ''));
  if (ba.length === 0 || ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

async function refreshProviderRatingAfterReview(db, orderId, clientId) {
  if (!orderId) return;
  try {
    const orderSnap = await db.collection('orders').doc(String(orderId)).get();
    const providerId = orderSnap.exists ? orderSnap.data()?.providerId : null;
    if (!providerId) return;
    const reviews = await db.collection('reviews').where('providerId', '==', providerId).get();
    if (reviews.empty) return;
    const total = reviews.docs.reduce((sum, d) => sum + Number(d.data().stars || 0), 0);
    const avg = parseFloat((total / reviews.size).toFixed(1));
    await db.collection('providers').doc(providerId).set(
      { rating: avg, totalReviews: reviews.size },
      { merge: true },
    );
    if (clientId) {
      await db.collection('users').doc(clientId).set(
        { xp: FieldValue.increment(30) },
        { merge: true },
      );
    }
  } catch (e) {
    console.error('post_review_rating_sync', e?.message || e);
  }
}

function createAppServer({ env = process.env } = {}) {
  const info = initFirebaseAdminForServer(env);
  const fnModule = require('./index.js');
  const db = admin.firestore();

  const callables = new Map();
  for (const [name, exported] of Object.entries(fnModule)) {
    if (
      exported &&
      typeof exported.run === 'function' &&
      exported.__trigger?.labels?.['deployment-callable'] === 'true'
    ) {
      callables.set(name, exported);
    }
  }

  const disabledLegacy = new Set([
    'generatePixHttp',
    'checkPaymentHttp',
    'processCardPaymentHttp',
    'aiAssistantHttp',
  ]);

  const storageRoot = env.STORAGE_ROOT || '/data/storage';
  const signingSecret = env.STORAGE_SIGNING_SECRET ||
    (info.appEnv === 'local' ? 'local-dev-contabo-signing-secret-01' : '');
  const storage = createContaboStorage({
    storageRoot,
    signingSecret,
    db,
    isAdmin: async (uid) => {
      const snap = await db.collection('users').doc(uid).get();
      return snap.exists && snap.data()?.type === 'admin';
    },
  });

  const allowedOrigins = parseCorsOrigins(env);
  const enforceAppCheck = env.ENFORCE_APP_CHECK === 'true';

  async function extractAuthContext(req) {
    const authHeader = String(req.headers.authorization || '');
    let auth = null;
    if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      if (token) {
        try {
          const decoded = await admin.auth().verifyIdToken(token);
          auth = { uid: decoded.uid, token: decoded };
        } catch {
          throw new StorageError(401, 'unauthenticated', 'Token de autenticação inválido ou expirado.');
        }
      }
    }
    let app = null;
    const appCheckToken = String(req.headers['x-firebase-appcheck'] || '').trim();
    if (appCheckToken) {
      try {
        const verified = await admin.appCheck().verifyToken(appCheckToken);
        app = { appId: verified.appId, token: verified.token };
      } catch {
        if (enforceAppCheck) {
          throw new StorageError(400, 'failed-precondition', 'Token App Check inválido.');
        }
      }
    }
    return { auth, app };
  }

  function applyCors(req, res) {
    const origin = String(req.headers.origin || '');
    if (origin && allowedOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Firebase-AppCheck');
  }

  const server = http.createServer(async (req, res) => {
    applyCors(req, res);
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = url.pathname;

    try {
      // 1. Healthcheck sem segredos
      if (req.method === 'GET' && (pathname === '/api/healthz' || pathname === '/healthz')) {
        sendJson(res, 200, {
          ok: true,
          mode: 'self-hosted-contabo',
          appEnv: info.appEnv,
          projectId: info.projectId,
          blazeRequired: false,
          callablesCount: callables.size,
          storageReady: fs.existsSync(storage.rootDir),
          paymentsEnabled: env.PAYMENTS_ENABLED === 'true' && info.appEnv === 'prod',
          ai360RealEnabled: env.AI_360_ENABLED === 'true',
        });
        return;
      }

      // 2. Callables migradas de Cloud Functions (POST /api/fn/:name)
      if (pathname.startsWith('/api/fn/')) {
        const name = decodeURIComponent(pathname.slice('/api/fn/'.length));
        if (disabledLegacy.has(name)) {
          sendJson(res, 410, { error: { status: 'FAILED_PRECONDITION', message: 'Endpoint público desativado. Use callable autenticado.' } });
          return;
        }
        if (req.method !== 'POST') {
          sendJson(res, 405, { error: { status: 'INVALID_ARGUMENT', message: 'Método HTTP não permitido.' } });
          return;
        }
        const handler = callables.get(name);
        if (!handler) {
          sendJson(res, 404, { error: { status: 'NOT_FOUND', message: `Função não encontrada: ${name}` } });
          return;
        }
        const { auth, app } = await extractAuthContext(req);
        const body = await readJsonBody(req, MAX_CALLABLE_BODY_BYTES);
        const payload = body && typeof body === 'object' && 'data' in body ? body.data : body;

        const result = await handler.run(payload ?? {}, {
          auth: auth || undefined,
          app: app || undefined,
          rawRequest: req,
        });

        // Hook equivalente ao trigger updateProviderRating (sem depender de Blaze)
        if (name === 'cadastrarAvaliacao' && result?.ok === true && !result?.data?.already && auth?.uid) {
          await refreshProviderRatingAfterReview(db, payload?.orderId, auth.uid);
        }

        sendJson(res, 200, { result });
        return;
      }

      // 3. Armazenamento persistente Contabo — Upload autenticado
      if (req.method === 'POST' && pathname === '/api/storage/upload') {
        const { auth } = await extractAuthContext(req);
        if (!auth?.uid) {
          throw new StorageError(401, 'unauthenticated', 'Login obrigatório para enviar arquivos.');
        }
        const body = await readJsonBody(req, MAX_STORAGE_BODY_BYTES);
        const uploaded = await storage.upload({
          uid: auth.uid,
          scope: body.scope,
          targetId: body.targetId,
          kind: body.kind || '',
          fileName: body.fileName,
          base64: body.base64,
        });
        sendJson(res, 200, { result: uploaded });
        return;
      }

      // 4. Armazenamento persistente Contabo — Gerar URL assinada temporária para recurso privado
      if (req.method === 'POST' && pathname === '/api/storage/sign') {
        const { auth } = await extractAuthContext(req);
        if (!auth?.uid) {
          throw new StorageError(401, 'unauthenticated', 'Login obrigatório.');
        }
        const body = await readJsonBody(req, 64 * 1024);
        const signed = await storage.signPrivatePath({
          uid: auth.uid,
          relPath: body.path,
          ttlSec: body.ttlSec,
        });
        sendJson(res, 200, { result: signed });
        return;
      }

      // 5. Leitura pública (somente avatares/lojas/locações — nunca chat_media/orders/documentos)
      if (req.method === 'GET' && pathname.startsWith('/api/storage/public/')) {
        const relPath = pathname
          .slice('/api/storage/public/'.length)
          .split('/')
          .map((seg) => decodeURIComponent(seg))
          .join('/');
        const file = await storage.readPublic(relPath);
        res.writeHead(200, {
          'Content-Type': file.mimeType,
          'Content-Length': String(file.bytes.length),
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'public, max-age=86400',
        });
        res.end(file.bytes);
        return;
      }

      // 6. Leitura privada (exige Bearer token ou assinatura HMAC válida + autorização Firestore)
      if (req.method === 'GET' && pathname.startsWith('/api/storage/private/')) {
        const relPath = pathname
          .slice('/api/storage/private/'.length)
          .split('/')
          .map((seg) => decodeURIComponent(seg))
          .join('/');
        let authUid = null;
        if (String(req.headers.authorization || '').startsWith('Bearer ')) {
          const { auth } = await extractAuthContext(req);
          authUid = auth?.uid || null;
        }
        const file = await storage.readPrivate({
          relPath,
          authUid,
          queryUid: url.searchParams.get('uid'),
          exp: url.searchParams.get('exp'),
          sig: url.searchParams.get('sig'),
        });
        res.writeHead(200, {
          'Content-Type': file.mimeType,
          'Content-Length': String(file.bytes.length),
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'private, no-store, max-age=0',
          'Content-Disposition': file.mimeType === 'application/pdf'
            ? `attachment; filename="${file.fileName}"`
            : `inline; filename="${file.fileName}"`,
        });
        res.end(file.bytes);
        return;
      }

      // 7. Jobs internos agendados (substituto gratuito do Cloud Scheduler)
      if (req.method === 'POST' && pathname.startsWith('/api/internal/jobs/')) {
        const expectedSecret = String(env.INTERNAL_CRON_SECRET || '').trim();
        if (expectedSecret.length < 16) {
          sendJson(res, 503, { error: { status: 'UNAVAILABLE', message: 'INTERNAL_CRON_SECRET não configurado.' } });
          return;
        }
        const provided = String(req.headers['x-internal-cron-secret'] || '');
        if (!safeEqual(provided, expectedSecret)) {
          sendJson(res, 401, { error: { status: 'UNAUTHENTICATED', message: 'Segredo interno inválido.' } });
          return;
        }
        const job = pathname.slice('/api/internal/jobs/'.length);
        if (job === 'lembretesAgenda' && typeof fnModule.lembretesAgenda?.run === 'function') {
          const out = await fnModule.lembretesAgenda.run();
          sendJson(res, 200, { result: { ok: true, job, out } });
          return;
        }
        if (job === 'cleanupOldOrders' && typeof fnModule.cleanupOldOrders?.run === 'function') {
          const out = await fnModule.cleanupOldOrders.run();
          sendJson(res, 200, { result: { ok: true, job, out } });
          return;
        }
        sendJson(res, 404, { error: { status: 'NOT_FOUND', message: 'Job interno desconhecido.' } });
        return;
      }

      sendJson(res, 404, { error: { status: 'NOT_FOUND', message: 'Rota não encontrada.' } });
    } catch (err) {
      if (err instanceof StorageError) {
        sendJson(res, err.status, {
          error: { status: toUpperStatus(err.code), message: err.message },
        });
        return;
      }
      const code = normalizeErrorCode(err);
      const status = HTTP_STATUS_BY_CODE[code] || 500;
      const message = status >= 500
        ? 'Erro interno ao processar a operação.'
        : String(err?.message || 'Falha na operação.');
      if (status >= 500) {
        console.error('API_INTERNAL_ERROR', pathname, err?.message || err);
      }
      sendJson(res, status, {
        error: { status: toUpperStatus(code), message },
      });
    }
  });

  // Agendador interno leve (sem Cloud Scheduler / Blaze)
  const timers = [];
  if (env.ENABLE_INTERNAL_SCHEDULER === 'true') {
    timers.push(setInterval(() => {
      if (typeof fnModule.lembretesAgenda?.run === 'function') {
        fnModule.lembretesAgenda.run().catch((e) => console.error('sched_lembretes', e?.message || e));
      }
    }, 60 * 60 * 1000).unref());
    timers.push(setInterval(() => {
      if (typeof fnModule.cleanupOldOrders?.run === 'function') {
        fnModule.cleanupOldOrders.run().catch((e) => console.error('sched_cleanup', e?.message || e));
      }
    }, 24 * 60 * 60 * 1000).unref());
  }

  server.on('close', () => {
    for (const t of timers) clearInterval(t);
  });

  return { server, callables, storage, info };
}

if (require.main === module) {
  const port = Number(process.env.PORT || DEFAULT_PORT);
  const host = process.env.HOST || '0.0.0.0';
  const { server, callables, info } = createAppServer({ env: process.env });
  server.listen(port, host, () => {
    console.log(JSON.stringify({
      event: 'carajas360_api_started',
      host,
      port,
      appEnv: info.appEnv,
      projectId: info.projectId,
      callables: callables.size,
      blazeRequired: false,
    }));
  });
  for (const sig of ['SIGTERM', 'SIGINT']) {
    process.on(sig, () => {
      server.close(() => process.exit(0));
    });
  }
}

module.exports = { createAppServer, initFirebaseAdminForServer };
