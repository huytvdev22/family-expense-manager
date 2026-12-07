/**
 * MODULE TÍNH TOÁN CHU KỲ SAO KÊ, CASHBACK VÀ QUYẾT TOÁN THẺ TÍN DỤNG
 * Single Source of Truth cho logic phân kỳ sao kê, cấn trừ hoàn tiền và lịch sử quyết toán.
 */
import type {
  CreditCard,
  SettlementBatch,
  Transaction,
  UnsettledCardGroup
} from '../types';

export interface CardBillingCycleInfo {
  // Ngày chốt sao kê của kỳ liền trước kỳ hiện tại
  previousStatementDate: string; // "YYYY-MM-DD"
  // Kỳ sao kê gần nhất đã chốt (đang đến hạn thanh toán)
  currentStatementDate: string; // "YYYY-MM-DD"
  currentDueDate: string; // "YYYY-MM-DD"
  // Kỳ sao kê tiếp theo đang tích lũy (chưa chốt)
  nextStatementDate: string; // "YYYY-MM-DD"
  nextDueDate: string; // "YYYY-MM-DD"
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

/**
 * Tính thông tin chu kỳ sao kê và hạn thanh toán cho thẻ tín dụng.
 * - Ngày chốt sao kê <= ngày tham chiếu: kỳ đó đã chốt (VD: chốt ngày 7, hôm nay ngày 7 -> kỳ chốt là 07 tháng này).
 * - Hỗ trợ cả 2 chuẩn: Cố định ngày (FIXED_DAY) và Số ngày sau sao kê (GRACE_PERIOD).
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

  if (refDay < actualStatementDayThisMonth) {
    // Chưa đến ngày chốt sao kê tháng này -> Kỳ đã chốt gần nhất là tháng trước
    pastYm = shiftMonth(refYear, refMonth, -1);
    upcomingYm = { year: refYear, month: refMonth };
  } else {
    // Đã đến hoặc qua ngày chốt sao kê tháng này -> Kỳ đã chốt là tháng này
    pastYm = { year: refYear, month: refMonth };
    upcomingYm = shiftMonth(refYear, refMonth, 1);
  }

  const prevYm = shiftMonth(pastYm.year, pastYm.month, -1);

  const prevStmtDate = createClampedMonthDate(prevYm.year, prevYm.month, statementDay);
  const pastStmtDate = createClampedMonthDate(pastYm.year, pastYm.month, statementDay);
  const upcomingStmtDate = createClampedMonthDate(upcomingYm.year, upcomingYm.month, statementDay);

  const calcDueDate = (stmtDate: Date): Date => {
    if (card.dueType === 'GRACE_PERIOD') {
      const graceDays =
        card.daysAfterStatement && card.daysAfterStatement > 0
          ? card.daysAfterStatement
          : card.gracePeriodDays
          ? Math.max(1, card.gracePeriodDays - 30)
          : 25;
      return new Date(stmtDate.getFullYear(), stmtDate.getMonth(), stmtDate.getDate() + graceDays);
    }

    // FIXED_DAY: Nếu ngày hạn thanh toán lớn hơn ngày chốt -> hạn thuộc cùng tháng với ngày chốt;
    // ngược lại -> hạn thuộc tháng kế tiếp sau ngày chốt.
    const dueDay = Math.min(Math.max(1, Math.round(card.paymentDueDay || 5)), 31);
    if (dueDay > stmtDate.getDate()) {
      return createClampedMonthDate(stmtDate.getFullYear(), stmtDate.getMonth(), dueDay);
    }
    const nextDueYm = shiftMonth(stmtDate.getFullYear(), stmtDate.getMonth(), 1);
    return createClampedMonthDate(nextDueYm.year, nextDueYm.month, dueDay);
  };

  return {
    previousStatementDate: formatYMD(prevStmtDate),
    currentStatementDate: formatYMD(pastStmtDate),
    currentDueDate: formatYMD(calcDueDate(pastStmtDate)),
    nextStatementDate: formatYMD(upcomingStmtDate),
    nextDueDate: formatYMD(calcDueDate(upcomingStmtDate))
  };
}

/**
 * Phân loại giao dịch thẻ tín dụng:
 * - 'STATEMENT': Phát sinh từ ngày <= ngày chốt sao kê gần nhất (thuộc kỳ đến hạn)
 * - 'NEXT_CYCLE': Phát sinh sau ngày chốt sao kê gần nhất (thuộc kỳ kế tiếp, chưa chốt)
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
 * Lấy tập hợp tất cả ID giao dịch Cashback đã gắn với các đợt quyết toán.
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
 * Xác định một giao dịch Cashback đã được quyết toán/cấn trừ vào một đợt sao kê hay chưa.
 */
export function isCashbackTransactionSettled(
  tx: Transaction,
  settledCashbackIds: Set<string>,
  settledExpenseTxs: Transaction[] = []
): boolean {
  if (tx.isSettled === true || Boolean(tx.settlementBatchId) || settledCashbackIds.has(tx.id)) {
    return true;
  }

  // Fallback tương thích dữ liệu cũ khi settlement_batches chưa lưu được lên Firestore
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
 * Tổng hợp các nhóm thẻ chưa tất toán: phân kỳ sao kê + cấn trừ cashback chưa quyết toán.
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

    // Chỉ lấy các khoản CHI tiêu quẹt thẻ (loại trừ nhầm lẫn nếu có giao dịch INCOME/cashback)
    const cardExpenseTxs = unsettledCardTransactions
      .filter((t) => t.cardId === card.id && t.type === 'EXPENSE' && !t.isCashback)
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

    // Lấy các khoản hoàn tiền chưa quyết toán của thẻ có bật cấn trừ trực tiếp vào dư nợ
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

    const statementTxs: Transaction[] = [];
    const nextCycleTxs: Transaction[] = [];
    cardExpenseTxs.forEach((t) => {
      if (classifyCardTransaction(t, cycleInfo) === 'STATEMENT') {
        statementTxs.push(t);
      } else {
        nextCycleTxs.push(t);
      }
    });

    const statementCashbackTxs: Transaction[] = [];
    const nextCycleCashbackTxs: Transaction[] = [];
    cardCashbackTxs.forEach((t) => {
      if (classifyCardTransaction(t, cycleInfo) === 'STATEMENT') {
        statementCashbackTxs.push(t);
      } else {
        nextCycleCashbackTxs.push(t);
      }
    });

    const statementGrossAmount = statementTxs.reduce((sum, t) => sum + t.amount, 0);
    const rawStatementCashback = statementCashbackTxs.reduce((sum, t) => sum + t.amount, 0);
    const statementCashbackAmount = rawStatementCashback;
    const statementAmount = Math.max(0, statementGrossAmount - rawStatementCashback);
    const carryOverCashbackAmount = Math.max(0, rawStatementCashback - statementGrossAmount);

    const nextCycleGrossAmount = nextCycleTxs.reduce((sum, t) => sum + t.amount, 0);
    const rawNextCycleCashback = nextCycleCashbackTxs.reduce((sum, t) => sum + t.amount, 0);
    const nextCycleCashbackAmount = rawNextCycleCashback + carryOverCashbackAmount;
    const nextCycleAmount = Math.max(0, nextCycleGrossAmount - nextCycleCashbackAmount);

    const totalGrossAmount = statementGrossAmount + nextCycleGrossAmount;
    const totalCashbackAmount = rawStatementCashback + rawNextCycleCashback;
    const totalAmount = Math.max(0, totalGrossAmount - totalCashbackAmount);

    return {
      card,
      currentStatementDate: cycleInfo.currentStatementDate,
      nextStatementDate: cycleInfo.nextStatementDate,
      statementTxs,
      statementGrossAmount,
      statementCashbackTxs,
      statementCashbackAmount,
      statementAmount,
      nextCycleTxs,
      nextCycleGrossAmount,
      nextCycleCashbackTxs,
      nextCycleCashbackAmount,
      carryOverCashbackAmount,
      nextCycleAmount,
      transactions: cardExpenseTxs,
      unsettledCashbackTxs: cardCashbackTxs,
      totalGrossAmount,
      totalCashbackAmount,
      totalAmount,
      currentDueDate: cycleInfo.currentDueDate,
      nextDueDate: cycleInfo.nextDueDate
    };
  });

  return groups.sort((a, b) => {
    if (a.statementAmount > 0 && b.statementAmount === 0) return -1;
    if (a.statementAmount === 0 && b.statementAmount > 0) return 1;
    if (a.statementTxs.length > 0 && b.statementTxs.length === 0) return -1;
    if (a.statementTxs.length === 0 && b.statementTxs.length > 0) return 1;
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
