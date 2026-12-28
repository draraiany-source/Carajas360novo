'use strict';

const COMMISSION_RATE = 0.15;

const SENSITIVE_FIELDS = [
  'price', 'total', 'providerId', 'clientId', 'status',
  'paymentStatus', 'payoutStatus', 'payoutProcessed',
  'commission', 'platformFee', 'providerAmount', 'transactionId',
  'cashbackGranted', 'paidAt', 'payoutAt',
];

const TRANSITIONS = {
  pending: ['accepted', 'cancelled'],
  accepted: ['inProgress', 'cancelled'],
  inProgress: ['completed', 'cancelled', 'disputed'],
  completed: [],
  cancelled: [],
  disputed: ['cancelled'],
};

const ACTIONS = {
  accept: 'accepted',
  start: 'inProgress',
  complete: 'completed',
  cancel: 'cancelled',
  decline: 'cancelled',
  dispute: 'disputed',
};

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

function isAllowedTransition(from, to) {
  return (TRANSITIONS[from] || []).includes(to);
}

function targetStatus(action) {
  return ACTIONS[action] || null;
}

function actorMayPerform(action, uid, clientId, providerId) {
  const isClient = uid === clientId;
  const isProvider = Boolean(providerId) && uid === providerId;
  switch (action) {
    case 'accept':
      return !isClient && (!providerId || uid === providerId);
    case 'start':
    case 'decline':
      return isProvider;
    case 'complete':
    case 'dispute':
    case 'cancel':
      return isClient || isProvider;
    default:
      return false;
  }
}

function completeBlockReason(currentStatus, paymentStatus) {
  if (currentStatus !== 'inProgress') return 'invalid_transition';
  if (paymentStatus !== 'paid') return 'payment_not_confirmed';
  return null;
}

const MIN_COMMISSION_RATE = 0.01;
const MAX_COMMISSION_RATE = 0.30;
const DEFAULT_CASHBACK_RATE = 0.02;
const MIN_CASHBACK_RATE = 0.0;
const MAX_CASHBACK_RATE = 0.15;

function resolveCommissionRate(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < MIN_COMMISSION_RATE || n > MAX_COMMISSION_RATE) {
    return COMMISSION_RATE;
  }
  return Math.round(n * 10000) / 10000;
}

function resolveCashbackRate(raw) {
  if (raw === undefined || raw === null || raw === '') return DEFAULT_CASHBACK_RATE;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < MIN_CASHBACK_RATE || n > MAX_CASHBACK_RATE) {
    return DEFAULT_CASHBACK_RATE;
  }
  return Math.round(n * 10000) / 10000;
}

function canPayout({
  status,
  paymentStatus,
  payoutProcessed,
  providerId,
  price,
  orderId,
  paymentOrderId,
  gatewayStatus,
  paidAmount,
  commissionRate,
}) {
  if (payoutProcessed) return { ok: false, reason: 'already_processed' };
  if (status !== 'completed') return { ok: false, reason: 'order_not_completed' };
  const paid = paymentStatus === 'paid' && gatewayStatus === 'approved';
  if (!paid) return { ok: false, reason: 'payment_not_confirmed' };
  if (!providerId) return { ok: false, reason: 'missing_provider' };
  const gross = Number(price);
  if (!Number.isFinite(gross) || !(gross > 0)) return { ok: false, reason: 'invalid_price' };
  if (!orderId || paymentOrderId !== orderId) {
    return { ok: false, reason: 'payment_order_mismatch' };
  }
  if (paidAmount == null || !Number.isFinite(Number(paidAmount)) || Math.abs(Number(paidAmount) - gross) > 0.009) {
    return { ok: false, reason: 'amount_mismatch' };
  }
  const effectiveRate = resolveCommissionRate(commissionRate);
  const commission = round2(gross * effectiveRate);
  const providerAmount = round2(gross - commission);
  return { ok: true, gross, commissionRate: effectiveRate, commission, providerAmount };
}

module.exports = {
  COMMISSION_RATE,
  MIN_COMMISSION_RATE,
  MAX_COMMISSION_RATE,
  DEFAULT_CASHBACK_RATE,
  MIN_CASHBACK_RATE,
  MAX_CASHBACK_RATE,
  SENSITIVE_FIELDS,
  TRANSITIONS,
  ACTIONS,
  round2,
  resolveCommissionRate,
  resolveCashbackRate,
  isAllowedTransition,
  targetStatus,
  actorMayPerform,
  completeBlockReason,
  canPayout,
};

