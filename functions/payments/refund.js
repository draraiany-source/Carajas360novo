'use strict';

/**
 * Reconciliação de estornos (ambiente simulado em emulador local ou webhook verificado futuro).
 *
 * REGRAS DE SEGURANÇA:
 * - Nunca realiza cobrança ou estorno financeiro real enquanto PAYMENTS_ENABLED !== 'true'.
 * - Em homologação/local, a reconciliação simulada exige estritamente:
 *   FUNCTIONS_EMULATOR === 'true', APP_ENV === 'local', GCLOUD_PROJECT === 'demo-carajas360',
 *   PAYMENTS_ENABLED !== 'true'.
 * - Idempotente: estorno repetido retorna `already: true` sem duplicar lançamentos ou auditoria.
 */

const { round2 } = require('../orderPolicy');

class RefundError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function isSimulatedRefundAllowed(env = process.env) {
  return (
    env?.FUNCTIONS_EMULATOR === 'true' &&
    env?.APP_ENV === 'local' &&
    env?.GCLOUD_PROJECT === 'demo-carajas360' &&
    env?.PAYMENTS_ENABLED !== 'true'
  );
}

function createRefundService({ db, env = process.env, now = () => new Date().toISOString() }) {
  async function reconcileSimulatedRefund({ orderId, actorUid, isAdmin = false, reason = '' }) {
    if (!isSimulatedRefundAllowed(env)) {
      throw new RefundError(
        'failed-precondition',
        'Reconciliação de estorno simulada permitida somente em emulador local demo.',
      );
    }
    const cleanOrderId = String(orderId || '').trim();
    if (!cleanOrderId) {
      throw new RefundError('invalid-argument', 'orderId obrigatório.');
    }
    if (!actorUid) {
      throw new RefundError('unauthenticated', 'Autenticação obrigatória.');
    }

    return db.runTransaction(async (tx) => {
      const order = await tx.get(`orders/${cleanOrderId}`);
      if (!order) {
        throw new RefundError('not-found', 'Pedido não encontrado.');
      }
      if (order.type === 'marketplace') {
        throw new RefundError(
          'failed-precondition',
          'Use o ledger isolado de simulação do marketplace para estornos de loja.',
        );
      }
      const isParticipant = order.clientId === actorUid || order.providerId === actorUid;
      if (!isParticipant && !isAdmin) {
        throw new RefundError('permission-denied', 'Sem permissão para reconciliar este estorno.');
      }
      if (order.refunded === true || order.refundStatus === 'refunded') {
        return {
          ok: true,
          already: true,
          simulated: true,
          orderId: cleanOrderId,
          refundStatus: 'refunded',
          refundAmount: Number(order.refundAmount || order.price || 0),
        };
      }
      if (order.paymentStatus !== 'paid') {
        throw new RefundError('failed-precondition', 'Somente pedidos pagos podem ser estornados.');
      }
      if (order.status !== 'cancelled' && order.refundRequested !== true) {
        throw new RefundError(
          'failed-precondition',
          'Cancele o pedido pago antes de reconciliar o estorno.',
        );
      }

      const amount = round2(Number(order.price || 0));
      if (!Number.isFinite(amount) || amount <= 0) {
        throw new RefundError('failed-precondition', 'Valor inválido para estorno.');
      }
      const existingPayment = order.transactionId
        ? await tx.get(`payments/${order.transactionId}`)
        : null;
      const at = now();
      tx.set(
        `orders/${cleanOrderId}`,
        {
          refundRequested: true,
          refunded: true,
          refundStatus: 'refunded',
          refundAmount: amount,
          refundedAt: at,
          refundSimulated: true,
          refundReason: String(reason || order.cancelReason || 'Estorno simulado reconciliado').slice(0, 200),
          paymentStatus: 'refunded',
          updatedAt: at,
        },
        { merge: true },
      );

      if (order.transactionId && existingPayment) {
        tx.set(
          `payments/${order.transactionId}`,
          {
            status: 'refunded',
            refundedAt: at,
            refundSimulated: true,
          },
          { merge: true },
        );
      }

      const auditId = `refund_sim_${cleanOrderId}`;
      tx.set(
        `financialAudits/${auditId}`,
        {
          orderId: cleanOrderId,
          actorUid,
          clientId: order.clientId || null,
          providerId: order.providerId || null,
          refundAmount: amount,
          status: 'refunded_simulated',
          simulated: true,
          reason: String(reason || order.cancelReason || 'Estorno simulado').slice(0, 200),
          createdAt: at,
        },
        { merge: true },
      );

      return {
        ok: true,
        already: false,
        simulated: true,
        orderId: cleanOrderId,
        refundStatus: 'refunded',
        refundAmount: amount,
      };
    });
  }

  return { reconcileSimulatedRefund };
}

module.exports = {
  RefundError,
  isSimulatedRefundAllowed,
  createRefundService,
};
