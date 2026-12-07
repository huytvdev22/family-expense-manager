/**
 * MODULE TÍNH TOÁN CHU KỲ SAO KÊ (MULTI-CYCLE), CASHBACK VÀ QUYẾT TOÁN THẺ TÍN DỤNG
 * Single Source of Truth cho phân kỳ sao kê theo từng tháng, cấn trừ cashback đúng kỳ và lịch sử quyết toán.
 */
import type {
  CardStatementCycle,
  CardStatementCycleStatus,
  CreditCard,
  SettlementBatch,
  Transaction,
  UnsettledCardGroup
} from '../types';

export interface CardBillingCycleInfo {
  currentCycleStartDate: string; // "YYYY-MM-DD"
  currentStatementDate: string; // "YYYY-MM-DD"
  currentDueDate: string; // "YYYY-MM-DD"
  nextCycleStartDate: string; // "YYYY-MM-DD"
  nextStatementDate: string; // "YYYY-MM-DD"
  nextDueDate: string; // "YYYY-MM-DD"
}

export interface CycleRangeInfo {
  cycleKey: string; // "YYYY-MM-DD" (= statementDate)
  startDate: string; // "YYYY-MM-DD"
  statementDate: string; // "YYYY-MM-DD"
  dueDate: string; // "YYYY-MM-DD"
  status: CardStatementCycleStatus;
  isClosed: boolean;
}

function formatYMD(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function clampStatementDay(rawDay?: number): number {
  const parsed = Number(rawDay);
  if (!Number.isFinite(parsed) || parsed < 1) return 20;
  return Math.min(31, Math.round(parsed));
}

function createClampedMonthDate(year: number, monthIndex: number, targetDay: number): Date {
  const maxDays = new Date(year, monthIndex + 1, 0).getDate();
  return new Date(year, monthIndex, Math.min(targetDay, maxDays));
}

function shiftMonth(year: number, monthIndex: number, deltaMonths: number): { year: number; month: number } {
  const d = new Date(year, monthIndex + deltaMonths, 1);
  return { year: d.getFullYear(), month: d.getMonth() };
}

function parseLocalYMD(dateStr: string | undefined, fallback: Date): { year: number; month: number; day: number } {
  if (dateStr && /^\d{4}-\d{2}-\d{2}/.test(dateStr)) {
    const y = parseInt(dateStr.slice(0, 4), 10);
    const m = parseInt(dateStr.slice(5, 7), 10) - 1;
    const d = parseInt(dateStr.slice(8, 10), 10);
    if (Number.isFinite(y) && Number.isFinite(m) && Number.isFinite(d) && m >= 0 && m <= 11 && d >= 1 && d <= 31) {
      return { year: y, month: m, day: d };
    }
  }
  return {
    year: fallback.getFullYear(),
    month: fallback.getMonth(),
    day: fallback.getDate()
  };
}

/**
 * Tính ngày đến hạn thanh toán cho một ngày chốt sao kê cụ thể.
 */
export function calcDueDateForStatement(card: CreditCard, stmtDate: Date): Date {
  if (card.dueType === 'GRACE_PERIOD') {
    const graceDays =
      card.daysAfterStatement && card.daysAfterStatement > 0
        ? card.daysAfterStatement
        : card.gracePeriodDays
        ? Math.max(1, card.gracePeriodDays - 30)
        : 25;
    return new Date(stmtDate.getFullYear(), stmtDate.getMonth(), stmtDate.getDate() + graceDays);
  }

  // FIXED_DAY: Nếu ngày hạn thanh toán > ngày chốt sao kê -> cùng tháng với ngày chốt;
  // ngược lại -> tháng kế tiếp sau ngày chốt.
  const dueDay = Math.min(Math.max(1, Math.round(card.paymentDueDay || 5)), 31);
  if (dueDay > stmtDate.getDate()) {
    return createClampedMonthDate(stmtDate.getFullYear(), stmtDate.getMonth(), dueDay);
  }
  const nextDueYm = shiftMonth(stmtDate.getFullYear(), stmtDate.getMonth(), 1);
  return createClampedMonthDate(nextDueYm.year, nextDueYm.month, dueDay);
}

/**
 * Xác định chính xác kỳ sao kê (startDate .. statementDate, dueDate, status) cho một ngày giao dịch.
 * - Ngày giao dịch <= ngày chốt tháng đó -> thuộc kỳ chốt tháng đó.
 * - Ngày giao dịch > ngày chốt tháng đó -> thuộc kỳ chốt tháng kế tiếp.
 */
export function getCycleForTransactionDate(
  txDate: string | undefined,
  card: CreditCard,
  referenceDate: Date = new Date()
): CycleRangeInfo {
  const { year, month, day } = parseLocalYMD(txDate, referenceDate);
  const statementDay = clampStatementDay(card.statementDay);
  const maxDaysThisMonth = new Date(year, month + 1, 0).getDate();
  const actualStmtDay = Math.min(statementDay, maxDaysThisMonth);

  let stmtYm: { year: number; month: number };
  let prevYm: { year: number; month: number };

  if (day <= actualStmtDay) {
    stmtYm = { year, month };
    prevYm = shiftMonth(year, month, -1);
  } else {
    stmtYm = shiftMonth(year, month, 1);
    prevYm = { year, month };
  }

  const stmtDate = createClampedMonthDate(stmtYm.year, stmtYm.month, statementDay);
  const prevStmtDate = createClampedMonthDate(prevYm.year, prevYm.month, statementDay);
  const startDate = new Date(prevStmtDate.getFullYear(), prevStmtDate.getMonth(), prevStmtDate.getDate() + 1);
  const dueDate = calcDueDateForStatement(card, stmtDate);

  const todayStr = formatYMD(referenceDate);
  const statementDateStr = formatYMD(stmtDate);
  const status: CardStatementCycleStatus =
    statementDateStr < todayStr ? 'CLOSED' : statementDateStr === todayStr ? 'CLOSING_TODAY' : 'OPEN';

  return {
    cycleKey: statementDateStr,
    startDate: formatYMD(startDate),
    statementDate: statementDateStr,
    dueDate: formatYMD(dueDate),
    status,
    isClosed: statementDateStr < todayStr
  };
}

/**
 * Thông tin tổng quan 2 kỳ gần nhất (kỳ đã chốt gần nhất và kỳ đang tích lũy / vừa chốt hôm nay).
 */
export function getCardBillingCycleInfo(
  card: CreditCard,
  referenceDate: Date = new Date()
): CardBillingCycleInfo {
  const refYear = referenceDate.getFullYear();
  const refMonth = referenceDate.getMonth();
  const refDay = referenceDate.getDate();

  const statementDay = clampStatementDay(card.statementDay);
  const maxDaysThisMonth = new Date(refYear, refMonth + 1, 0).getDate();
  const actualStatementDayThisMonth = Math.min(statementDay, maxDaysThisMonth);

  let pastYm: { year: number; month: number };
  let upcomingYm: { year: number; month: number };

  if (refDay <= actualStatementDayThisMonth) {
    // Chưa qua ngày chốt tháng này (bao gồm đúng ngày chốt): kỳ đã chốt trước đó là tháng trước, kỳ hiện tại là tháng này
    pastYm = shiftMonth(refYear, refMonth, -1);
    upcomingYm = { year: refYear, month: refMonth };
  } else {
    // Đã qua ngày chốt tháng này -> kỳ vừa chốt là tháng này, kỳ kế tiếp là tháng sau
    pastYm = { year: refYear, month: refMonth };
    upcomingYm = shiftMonth(refYear, refMonth, 1);
  }

  const prevYm = shiftMonth(pastYm.year, pastYm.month, -1);

  const prevStmtDate = createClampedMonthDate(prevYm.year, prevYm.month, statementDay);
  const pastStmtDate = createClampedMonthDate(pastYm.year, pastYm.month, statementDay);
  const upcomingStmtDate = createClampedMonthDate(upcomingYm.year, upcomingYm.month, statementDay);

  const pastStartDate = new Date(prevStmtDate.getFullYear(), prevStmtDate.getMonth(), prevStmtDate.getDate() + 1);
  const upcomingStartDate = new Date(pastStmtDate.getFullYear(), pastStmtDate.getMonth(), pastStmtDate.getDate() + 1);

  return {
    currentCycleStartDate: formatYMD(pastStartDate),
    currentStatementDate: formatYMD(pastStmtDate),
    currentDueDate: formatYMD(calcDueDateForStatement(card, pastStmtDate)),
    nextCycleStartDate: formatYMD(upcomingStartDate),
    nextStatementDate: formatYMD(upcomingStmtDate),
    nextDueDate: formatYMD(calcDueDateForStatement(card, upcomingStmtDate))
  };
}

/**
 * Phân loại 2 nhánh tương thích ngược dựa trên ngày chốt sao kê gần nhất.
 */
export function classifyCardTransaction(
  tx: Pick<Transaction, 'date'>,
  cycleInfo: CardBillingCycleInfo
): 'STATEMENT' | 'NEXT_CYCLE' {
  const txDate = tx.date || '';
  if (txDate <= cycleInfo.currentStatementDate) {
    return 'STATEMENT';
  }
  return 'NEXT_CYCLE';
}

/**
 * Tập hợp tất cả ID giao dịch Cashback đã gắn với các đợt quyết toán.
 */
export function getSettledCashbackTxIdSet(rawSettlementBatches: SettlementBatch[]): Set<string> {
  const ids = new Set<string>();
  rawSettlementBatches.forEach((b) => {
    if (b.cashbackTxId) ids.add(b.cashbackTxId);
    if (b.createdCashbackTxId) ids.add(b.createdCashbackTxId);
    (b.cashbackTxIds || []).forEach((id) => {
      if (id) ids.add(id);
    });
    (b.appliedCashbackTxIds || []).forEach((id) => {
      if (id) ids.add(id);
    });
  });
  return ids;
}

/**
 * Xác định giao dịch Cashback đã được quyết toán / cấn trừ vào một đợt sao kê hay chưa.
 */
export function isCashbackTransactionSettled(
  tx: Transaction,
  settledCashbackIds: Set<string>,
  settledExpenseTxs: Transaction[] = []
): boolean {
  if (tx.isSettled === true || Boolean(tx.settlementBatchId) || settledCashbackIds.has(tx.id)) {
    return true;
  }

  // Fallback dữ liệu cũ khi settlement_batches chưa lưu được lên Firestore
  if (
    tx.note &&
    tx.note.startsWith('Hoàn tiền (Cashback) sao kê thẻ') &&
    tx.cardId &&
    settledExpenseTxs.some((exp) => exp.cardId === tx.cardId && exp.settledAt === tx.date)
  ) {
    return true;
  }

  return false;
}

/**
 * Tổng hợp từng thẻ tín dụng theo từng kỳ sao kê độc lập (Multi-Cycle Bucketing).
 * - Tách riêng từng kỳ theo ngày giao dịch (không gộp nhiều tháng cũ vào chung 1 kỳ).
 * - Cashback chỉ cấn trừ vào đúng kỳ sao kê tương ứng; tuyệt đối không kéo sang kỳ khác.
 */
export function buildUnsettledCardGroups(params: {
  activeCreditCards: CreditCard[];
  unsettledCardTransactions: Transaction[];
  cashbackTransactions: Transaction[];
  rawSettlementBatches: SettlementBatch[];
  settledCardTransactions?: Transaction[];
  referenceDate?: Date;
}): UnsettledCardGroup[] {
  const {
    activeCreditCards,
    unsettledCardTransactions,
    cashbackTransactions,
    rawSettlementBatches,
    settledCardTransactions = [],
    referenceDate = new Date()
  } = params;

  const settledCashbackIds = getSettledCashbackTxIdSet(rawSettlementBatches);

  const groups = activeCreditCards.map((card) => {
    const cycleInfo = getCardBillingCycleInfo(card, referenceDate);

    // Chỉ lấy các khoản CHI tiêu quẹt thẻ chưa quyết toán
    const cardExpenseTxs = unsettledCardTransactions
      .filter((t) => t.cardId === card.id && t.type === 'EXPENSE' && !t.isCashback)
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

    // Nhóm chi tiêu vào từng kỳ sao kê độc lập
    const cyclesByKey = new Map<
      string,
      {
        meta: CycleRangeInfo;
        expenseTxs: Transaction[];
        cashbackTxs: Transaction[];
      }
    >();

    cardExpenseTxs.forEach((tx) => {
      const meta = getCycleForTransactionDate(tx.date, card, referenceDate);
      let bucket = cyclesByKey.get(meta.cycleKey);
      if (!bucket) {
        bucket = { meta, expenseTxs: [], cashbackTxs: [] };
        cyclesByKey.set(meta.cycleKey, bucket);
      }
      bucket.expenseTxs.push(tx);
    });

    // Lấy các khoản cashback chưa quyết toán có bật cấn trừ trực tiếp vào dư nợ
    const cardCashbackTxs = cashbackTransactions
      .filter(
        (t) =>
          t.cardId === card.id &&
          t.type === 'INCOME' &&
          t.isCashback === true &&
          t.amount > 0 &&
          t.applyToCardBalance !== false &&
          !isCashbackTransactionSettled(t, settledCashbackIds, settledCardTransactions)
      )
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

    const unmatchedCashbackTxs: Transaction[] = [];

    cardCashbackTxs.forEach((cbTx) => {
      const cbMeta = getCycleForTransactionDate(cbTx.date, card, referenceDate);
      const bucket = cyclesByKey.get(cbMeta.cycleKey);
      if (bucket) {
        bucket.cashbackTxs.push(cbTx);
      } else {
        // Không có giao dịch chi tiêu trong kỳ tương ứng -> giữ tách biệt, không trừ bừa sang kỳ khác
        unmatchedCashbackTxs.push(cbTx);
      }
    });

    const cycles: CardStatementCycle[] = Array.from(cyclesByKey.values())
      .sort((a, b) => a.meta.statementDate.localeCompare(b.meta.statementDate))
      .map(({ meta, expenseTxs, cashbackTxs }) => {
        const grossAmount = expenseTxs.reduce((sum, t) => sum + t.amount, 0);
        const cashbackAmount = cashbackTxs.reduce((sum, t) => sum + t.amount, 0);
        const netAmount = Math.max(0, grossAmount - cashbackAmount);

        return {
          cycleKey: meta.cycleKey,
          startDate: meta.startDate,
          statementDate: meta.statementDate,
          dueDate: meta.dueDate,
          status: meta.status,
          isClosed: meta.isClosed,
          expenseTxs,
          grossAmount,
          cashbackTxs,
          cashbackAmount,
          netAmount
        };
      });

    const closedCycles = cycles.filter((c) => c.isClosed);
    const openCycles = cycles.filter((c) => !c.isClosed);

    const statementTxs = closedCycles.flatMap((c) => c.expenseTxs);
    const statementAmount = closedCycles.reduce((sum, c) => sum + c.netAmount, 0);

    const nextCycleTxs = openCycles.flatMap((c) => c.expenseTxs);
    const nextCycleAmount = openCycles.reduce((sum, c) => sum + c.netAmount, 0);

    const totalGrossAmount = cycles.reduce((sum, c) => sum + c.grossAmount, 0);
    const totalCashbackAmount = cycles.reduce((sum, c) => sum + c.cashbackAmount, 0);
    const totalAmount = statementAmount + nextCycleAmount;

    const currentDueDate = closedCycles[0]?.dueDate || cycleInfo.currentDueDate;
    const nextDueDate = openCycles[0]?.dueDate || cycleInfo.nextDueDate;

    return {
      card,
      cycles,
      closedCycles,
      openCycles,
      unmatchedCashbackTxs,
      currentStatementDate: closedCycles[0]?.statementDate || cycleInfo.currentStatementDate,
      nextStatementDate: openCycles[0]?.statementDate || cycleInfo.nextStatementDate,
      statementTxs,
      statementAmount,
      nextCycleTxs,
      nextCycleAmount,
      transactions: cardExpenseTxs,
      unsettledCashbackTxs: cardCashbackTxs,
      totalGrossAmount,
      totalCashbackAmount,
      totalAmount,
      currentDueDate,
      nextDueDate
    };
  });

  return groups.sort((a, b) => {
    if (a.statementAmount > 0 && b.statementAmount === 0) return -1;
    if (a.statementAmount === 0 && b.statementAmount > 0) return 1;
    if (a.closedCycles.length > 0 && b.closedCycles.length === 0) return -1;
    if (a.closedCycles.length === 0 && b.closedCycles.length > 0) return 1;
    if (a.totalAmount > 0 && b.totalAmount === 0) return -1;
    if (a.totalAmount === 0 && b.totalAmount > 0) return 1;
    return a.currentDueDate.localeCompare(b.currentDueDate);
  });
}

/**
 * Thống kê tổng tiền hoàn thẻ (Cashback) theo từng thẻ và toàn tổ ấm, chống tính trùng.
 */
export function computeCardCashbackStats(
  cashbackTransactions: Transaction[],
  rawSettlementBatches: SettlementBatch[]
): {
  cardCashbackByCardId: Record<string, number>;
  totalCardCashback: number;
} {
  const byCard: Record<string, number> = {};
  let total = 0;

  const countedTxAmount = new Map<string, number>();
  cashbackTransactions.forEach((tx) => {
    if (tx.amount > 0) {
      const cId = tx.cardId || 'unknown';
      byCard[cId] = (byCard[cId] || 0) + tx.amount;
      total += tx.amount;
      countedTxAmount.set(tx.id, tx.amount);
    }
  });

  rawSettlementBatches.forEach((batch) => {
    if (!batch.cashbackAmount || batch.cashbackAmount <= 0) return;

    const batchCbIds = new Set<string>();
    if (batch.cashbackTxId) batchCbIds.add(batch.cashbackTxId);
    if (batch.createdCashbackTxId) batchCbIds.add(batch.createdCashbackTxId);
    (batch.cashbackTxIds || []).forEach((id) => {
      if (id) batchCbIds.add(id);
    });
    (batch.appliedCashbackTxIds || []).forEach((id) => {
      if (id) batchCbIds.add(id);
    });

    let coveredAmount = 0;
    batchCbIds.forEach((id) => {
      coveredAmount += countedTxAmount.get(id) || 0;
    });

    const uncovered = batch.cashbackAmount - coveredAmount;
    if (uncovered > 0) {
      const cId = batch.cardId || 'unknown';
      byCard[cId] = (byCard[cId] || 0) + uncovered;
      total += uncovered;
    }
  });

  return {
    cardCashbackByCardId: byCard,
    totalCardCashback: total
  };
}

/**
 * Tổng hợp danh sách các đợt đã quyết toán sao kê (kết hợp batch chính thức và fallback legacy).
 */
export function buildSettlementBatches(params: {
  rawSettlementBatches: SettlementBatch[];
  settledCardTransactions: Transaction[];
  cashbackTransactions: Transaction[];
  creditCards: CreditCard[];
  householdId: string;
  fallbackDate?: string;
}): SettlementBatch[] {
  const {
    rawSettlementBatches,
    settledCardTransactions,
    cashbackTransactions,
    creditCards,
    householdId,
    fallbackDate = formatYMD(new Date())
  } = params;

  const batchedTxIds = new Set<string>();
  rawSettlementBatches.forEach((b) => {
    (b.txIds || []).forEach((id) => batchedTxIds.add(id));
  });

  const unbatchedSettled = settledCardTransactions.filter(
    (t) => t.type === 'EXPENSE' && !t.isCashback && !batchedTxIds.has(t.id)
  );

  if (unbatchedSettled.length === 0) {
    return rawSettlementBatches;
  }

  const legacyGroups: Record<string, Transaction[]> = {};
  unbatchedSettled.forEach((t) => {
    const key = `${t.cardId || 'unknown'}_${t.settledAt || t.date || 'unknown'}_${t.settledBy || 'Chồng'}`;
    if (!legacyGroups[key]) {
      legacyGroups[key] = [];
    }
    legacyGroups[key].push(t);
  });

  const knownBatchCbIds = getSettledCashbackTxIdSet(rawSettlementBatches);

  const synthesizedBatches: SettlementBatch[] = Object.entries(legacyGroups).map(([key, txs]) => {
    const first = txs[0];
    const card = creditCards.find((c) => c.id === first.cardId);
    const settledAtDate = first.settledAt || first.date || fallbackDate;
    const settledByPerson = (first.settledBy as 'Chồng' | 'Vợ') || 'Chồng';
    const totalAmount = txs.reduce((sum, t) => sum + t.amount, 0);

    const matchingCashbacks = cashbackTransactions.filter(
      (cb) =>
        !knownBatchCbIds.has(cb.id) &&
        cb.cardId === first.cardId &&
        (cb.settlementBatchId
          ? txs.some((t) => t.settlementBatchId && t.settlementBatchId === cb.settlementBatchId)
          : cb.isSettled === true && cb.settledAt === settledAtDate)
    );

    const cbAmount = matchingCashbacks.reduce((sum, cb) => sum + cb.amount, 0);

    return {
      id: `legacy_${key}`,
      householdId,
      cardId: first.cardId || '',
      cardName: card?.name || first.cardName || 'Thẻ tín dụng',
      cardColor: card?.color || '#0F3D39',
      last4Digits: card?.last4Digits || '',
      amount: totalAmount,
      cashbackAmount: cbAmount > 0 ? cbAmount : undefined,
      netAmount: cbAmount > 0 ? Math.max(0, totalAmount - cbAmount) : undefined,
      cashbackTxIds: matchingCashbacks.length > 0 ? matchingCashbacks.map((c) => c.id) : undefined,
      txIds: txs.map((t) => t.id),
      settledAt: settledAtDate,
      settledBy: settledByPerson,
      createdAt: first.timestamp || Date.now(),
      txSnapshots: txs.map((t) => ({
        id: t.id,
        note: t.note || t.categoryName,
        amount: t.amount,
        date: t.date,
        categoryName: t.categoryName,
        paidBy: t.paidBy
      }))
    };
  });

  const all = [...rawSettlementBatches, ...synthesizedBatches];
  return all.sort((a, b) => {
    const cmpDate = (b.settledAt || '').localeCompare(a.settledAt || '');
    if (cmpDate !== 0) return cmpDate;
    return b.createdAt - a.createdAt;
  });
}
