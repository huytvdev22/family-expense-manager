import React, { useState } from 'react';
import { 
  Clock, 
  Check, 
  Calendar, 
  Pencil, 
  CreditCard as CardIcon, 
  ChevronDown, 
  ChevronUp, 
  Receipt, 
  CheckCircle2,
  Plus,
  History,
  Gift,
  Sparkles
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatVND, formatCompactVND, formatDueDateBadge, formatDisplayDate, formatTxMonth } from '../utils/currency';
import { renderCategoryIcon } from '../utils/categoryIcons';
import { playActionClick } from '../utils/audio';
import { triggerHaptic } from '../utils/haptics';
import { EditPendingExpenseModal } from './EditPendingExpenseModal';
import { ConfirmPaidBottomSheet } from './ConfirmPaidBottomSheet';
import { SettleCreditCardBottomSheet } from './SettleCreditCardBottomSheet';
import { CardManagerModal } from './CardManagerModal';
import { EditTransactionModal } from './EditTransactionModal';
import { SettlementHistoryBottomSheet } from './SettlementHistoryBottomSheet';
import { AIBatchImportModal } from './AIBatchImportModal';
import type { PendingExpense, CreditCard, Transaction, UnsettledCardGroup } from '../types';

export const PendingExpensesSection: React.FC = () => {
  const { 
    activePendingExpenses, 
    totalPendingAmount, 
    compactCurrency, 
    categories,
    unsettledCardExpenses,
    totalUnsettledCardAmount,
    activeCreditCards,
    currentYearMonth,
    settlementBatches,
    cardCashbackByCardId,
    totalCardCashback
  } = useApp();

  // Modal chỉnh sửa khoản chờ hóa đơn rời
  const [selectedItem, setSelectedItem] = useState<PendingExpense | null>(null);
  const [confirmingItem, setConfirmingItem] = useState<PendingExpense | null>(null);

  // Modal chỉnh sửa khoản quẹt thẻ tín dụng
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);

  // Bottom Sheet quyết toán thẻ tín dụng (lưu cardId & cycleKey để luôn lấy dữ liệu realtime)
  const [settlingTarget, setSettlingTarget] = useState<{ cardId: string; cycleKey?: string } | null>(null);
  const settlingGroup = settlingTarget
    ? unsettledCardExpenses.find((g) => g.card.id === settlingTarget.cardId) || null
    : null;

  const formatShortDM = (ymd: string) => {
    if (!ymd || ymd.length < 10) return ymd;
    return `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
  };

  // Modal quản lý thẻ tín dụng
  const [isCardManagerOpen, setIsCardManagerOpen] = useState<boolean>(false);

  // Bottom Sheet lịch sử quyết toán thẻ tín dụng
  const [isHistoryOpen, setIsHistoryOpen] = useState<boolean>(false);

  // Modal Nhập hóa đơn từ AI
  const [isAIModalOpen, setIsAIModalOpen] = useState<boolean>(false);

  // Trạng thái mở rộng accordion danh sách giao dịch con của từng thẻ
  const [expandedCardIds, setExpandedCardIds] = useState<Record<string, boolean>>({});

  const displayAmount = (amount: number) => {
    return compactCurrency ? formatCompactVND(amount) : formatVND(amount);
  };

  const toggleExpandCard = (cardId: string) => {
    playActionClick();
    triggerHaptic(6);
    setExpandedCardIds((prev) => ({
      ...prev,
      [cardId]: !prev[cardId]
    }));
  };

  const handleOpenItem = (item: PendingExpense) => {
    playActionClick();
    triggerHaptic(8);
    setSelectedItem(item);
  };

  const handleOpenTransaction = (tx: Transaction) => {
    playActionClick();
    triggerHaptic(8);
    setEditingTransaction(tx);
  };

  const handleQuickConfirmPaid = (e: React.MouseEvent, item: PendingExpense) => {
    e.stopPropagation();
    playActionClick();
    triggerHaptic(10);
    setConfirmingItem(item);
  };

  const handleOpenSettleSheet = (
    e: React.MouseEvent,
    group: UnsettledCardGroup,
    cycleKey?: string
  ) => {
    e.stopPropagation();
    playActionClick();
    triggerHaptic(10);
    setSettlingTarget({ cardId: group.card.id, cycleKey });
  };

  const hasCreditCards = activeCreditCards.length > 0;
  const hasDirectExpenses = activePendingExpenses.length > 0;
  const totalAllPending = totalPendingAmount + totalUnsettledCardAmount;

  // Render một dòng giao dịch quẹt thẻ
  const renderCardTxRow = (tx: Transaction) => {
    const cat = categories.find((c) => c.id === tx.categoryId);
    const isPastMonth = (tx.date || '') < `${currentYearMonth}-01`;

    return (
      <div
        key={tx.id}
        onClick={() => handleOpenTransaction(tx)}
        className="py-2.5 px-2 -mx-1 rounded-xl flex items-center justify-between gap-2 text-xs hover:bg-white active:bg-[#F5F3EF] transition-all cursor-pointer group select-none"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-7 h-7 rounded-xl flex items-center justify-center shrink-0 border border-[#E6E2DA] bg-white shadow-2xs group-hover:border-[#0F3D39]/40 transition-colors">
            {renderCategoryIcon(cat?.icon, "w-3.5 h-3.5", cat?.color || '#0F3D39')}
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <p className="font-semibold text-[#1C1917] truncate group-hover:text-[#0F3D39] transition-colors">
                {tx.note || tx.categoryName}
              </p>
              {isPastMonth && (
                <span className="text-[9px] px-1.5 py-0.2 rounded-md bg-[#FEF3C7] text-[#92400E] font-medium border border-[#FDE68A] shrink-0 font-mono">
                  {formatTxMonth(tx.date)}
                </span>
              )}
            </div>
            <p className="text-[10px] text-[#78716C] font-mono mt-0.5">
              {formatDisplayDate(tx.date)} • {tx.paidBy} quẹt
              {tx.goalName && (
                <span className="text-[#0F3D39] ml-1 truncate">
                  • 🎯 {tx.goalName}
                </span>
              )}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="font-mono font-bold text-[#1C1917] tabular-nums">
            {formatVND(tx.amount)}
          </span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleOpenTransaction(tx);
            }}
            className="text-[#A8A29E] hover:text-[#0F3D39] p-1 rounded-lg hover:bg-[#F5F3EF] opacity-70 group-hover:opacity-100 transition-all cursor-pointer"
            title="Chỉnh sửa khoản quẹt thẻ"
            aria-label="Chỉnh sửa"
          >
            <Pencil className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  };

  // Render một dòng hoàn tiền (Cashback) từ thẻ tín dụng
  const renderCardCashbackRow = (tx: Transaction, badgeText = 'Cấn trừ kỳ này') => {
    return (
      <div
        key={tx.id}
        onClick={() => handleOpenTransaction(tx)}
        className="py-2 px-2 -mx-1 rounded-xl flex items-center justify-between gap-2 text-xs bg-[#ECFDF5]/60 hover:bg-[#ECFDF5] transition-all cursor-pointer group select-none"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-7 h-7 rounded-xl flex items-center justify-center shrink-0 border border-[#A7F3D0] bg-white text-[#059669] shadow-2xs">
            <Gift className="w-3.5 h-3.5" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
              <p className="font-semibold text-[#065F46] truncate">
                {tx.note || 'Hoàn tiền (Cashback)'}
              </p>
              <span className="text-[9px] px-1.5 py-0.2 rounded-md bg-white text-[#059669] font-bold border border-[#A7F3D0] shrink-0">
                {badgeText}
              </span>
            </div>
            <p className="text-[10px] text-[#047857]/80 font-mono mt-0.5">
              {formatDisplayDate(tx.date)} • {tx.paidBy} nhận
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="font-mono font-bold text-[#059669] tabular-nums">
            -{formatVND(tx.amount)}
          </span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleOpenTransaction(tx);
            }}
            className="text-[#059669]/60 hover:text-[#059669] p-1 rounded-lg hover:bg-white transition-all cursor-pointer"
            title="Chỉnh sửa khoản hoàn tiền"
            aria-label="Chỉnh sửa hoàn tiền"
          >
            <Pencil className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  };

  // TRƯỜNG HỢP 1: Gia đình chưa kết nối thẻ tín dụng VÀ cũng không có hóa đơn chờ chi
  if (!hasCreditCards && !hasDirectExpenses) {
    return (
      <>
        <section className="bg-white border border-[#E6E2DA] rounded-3xl p-4 sm:p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#B45309]" />
              <h2 className="text-xs uppercase tracking-wider font-semibold text-[#78716C]">
                Khoản chờ thanh toán
              </h2>
            </div>
            <button
              type="button"
              onClick={() => {
                playActionClick();
                setIsCardManagerOpen(true);
              }}
              className="text-[11px] text-[#0F3D39] hover:underline font-semibold flex items-center gap-1 cursor-pointer"
            >
              <CardIcon className="w-3.5 h-3.5" />
              <span>+ Thẻ tín dụng</span>
            </button>
          </div>
          <p className="text-xs text-[#A8A29E] mt-2 text-center py-2">
            Không có hóa đơn hay khoản chi nào đang chờ đến hạn.
          </p>
        </section>

        {/* Modal Quản lý thẻ tín dụng gia đình */}
        <CardManagerModal
          isOpen={isCardManagerOpen}
          onClose={() => setIsCardManagerOpen(false)}
        />
      </>
    );
  }

  // TRƯỜNG HỢP 2: Có thẻ tín dụng HOẶC có hóa đơn chờ chi
  return (
    <>
      <section className="bg-white border border-[#E6E2DA] rounded-3xl p-4 sm:p-5 shadow-sm space-y-3">
        {/* Header Section */}
        <div className="flex items-center justify-between pb-2.5 border-b border-[#F5F3EF]">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-5 h-5 rounded-lg bg-[#FEF3C7] text-[#B45309] flex items-center justify-center shrink-0">
              <Clock className="w-3.5 h-3.5 stroke-[2.5]" />
            </div>
            <h2 className="text-xs uppercase tracking-wider font-bold text-[#1C1917] truncate">
              Khoản chờ thanh toán
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {totalAllPending > 0 && (
              <div className="flex items-center gap-1 font-mono text-xs text-[#B45309] font-bold">
                <span className="text-[11px] text-[#78716C] font-normal hidden sm:inline">Tổng chờ:</span>
                <span>{displayAmount(totalAllPending)}</span>
              </div>
            )}

            {/* Nút truy cập nhanh Quản lý thẻ */}
            <button
              type="button"
              onClick={() => {
                playActionClick();
                setIsCardManagerOpen(true);
              }}
              className="text-[11px] text-[#0F3D39] hover:text-[#134E48] hover:bg-[#F5F3EF] px-2 py-1 rounded-xl flex items-center gap-1 font-semibold transition-colors cursor-pointer"
              title="Quản lý thẻ tín dụng"
            >
              <CardIcon className="w-3.5 h-3.5" />
              <span>{hasCreditCards ? 'Thẻ' : '+ Thẻ'}</span>
            </button>

            {/* Nút Nhập hóa đơn từ AI */}
            <button
              type="button"
              onClick={() => {
                playActionClick();
                triggerHaptic(10);
                setIsAIModalOpen(true);
              }}
              className="text-[11px] text-[#15803D] hover:text-[#166534] hover:bg-[#F0FDF4] px-2 py-1 rounded-xl flex items-center gap-1 font-semibold transition-colors cursor-pointer border border-[#BBF7D0]"
              title="Nhập hóa đơn/khoản chờ từ ảnh bằng AI"
            >
              <Sparkles className="w-3 h-3 text-[#15803D]" />
              <span>+ Hóa đơn AI</span>
            </button>
          </div>
        </div>

        {/* PHÂN KHU 1: THẺ TÍN DỤNG (Chỉ hiển thị khi đã có thẻ tín dụng) */}
        {hasCreditCards && (
          <div className="space-y-2">
            <div className="flex items-center justify-between px-0.5">
              <span className="text-[11px] font-bold text-[#78716C] uppercase tracking-wider flex items-center gap-1.5">
                <CardIcon className="w-3.5 h-3.5 text-[#0F3D39]" />
                Thẻ tín dụng ({unsettledCardExpenses.length})
              </span>

              {/* Nút xem Lịch sử quyết toán thẻ & Cashback */}
              <button
                type="button"
                onClick={() => {
                  playActionClick();
                  triggerHaptic(8);
                  setIsHistoryOpen(true);
                }}
                className="text-[11px] text-[#0F3D39] hover:text-[#134E48] hover:bg-[#F5F3EF] px-2 py-0.5 rounded-lg flex items-center gap-1 font-semibold transition-colors cursor-pointer"
                title="Xem lịch sử các đợt đã quyết toán thẻ & hoàn tiền Cashback"
              >
                <History className="w-3.5 h-3.5 text-[#0F3D39]" />
                <span>Lịch sử & Cashback</span>
                {(settlementBatches.length > 0 || totalCardCashback > 0) && (
                  <span className="px-1.5 h-4 rounded-full bg-[#E7EFEF] text-[#0F3D39] text-[9px] font-mono font-bold flex items-center justify-center">
                    {settlementBatches.length}
                  </span>
                )}
              </button>
            </div>

            <div className="space-y-2">
              {unsettledCardExpenses.map((group) => {
                const {
                  card,
                  cycles,
                  closedCycles,
                  openCycles,
                  unmatchedCashbackTxs,
                  statementTxs,
                  statementAmount,
                  nextCycleTxs,
                  nextCycleAmount,
                  totalAmount
                } = group;
                const isExpanded = Boolean(expandedCardIds[card.id]);
                const firstClosed = closedCycles[0];
                const firstOpen = openCycles[0];
                const hasClosedDue = closedCycles.length > 0 && statementAmount > 0;
                const hasClosedZero = closedCycles.length > 0 && statementAmount === 0;
                const hasOpenCycles = openCycles.length > 0;
                const hasAnyExpenses = cycles.length > 0;
                const hasUnmatchedCashback = unmatchedCashbackTxs.length > 0;
                const hasAnyBalance = totalAmount > 0;
                const cardCashback = cardCashbackByCardId[card.id] || 0;

                const closedDueBadge = firstClosed ? formatDueDateBadge(firstClosed.dueDate) : null;
                const primaryDisplayAmount = closedCycles.length > 0 ? statementAmount : nextCycleAmount;

                return (
                  <div
                    key={card.id}
                    className="border border-[#E6E2DA] rounded-2xl overflow-hidden bg-white shadow-2xs transition-all hover:border-[#0F3D39]/30"
                  >
                    {/* Header Thẻ tinh gọn */}
                    <div
                      onClick={() => toggleExpandCard(card.id)}
                      className="p-3 sm:p-3.5 flex items-center justify-between gap-3 cursor-pointer hover:bg-[#FAF9F6]/60 transition-colors select-none"
                    >
                      {/* Cột trái: Icon thẻ & Tên thẻ + 4 số cuối */}
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className="w-8 h-8 rounded-xl flex items-center justify-center text-white shadow-2xs shrink-0"
                          style={{ backgroundColor: card.color || '#0F3D39' }}
                        >
                          <CardIcon className="w-4 h-4" />
                        </div>

                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <p className="text-xs font-bold text-[#1C1917] truncate">
                              {card.name} •••• {card.last4Digits}
                            </p>
                            {cardCashback > 0 && (
                              <span
                                title={`Tổng tiền đã hoàn (Cashback) của thẻ ${card.name}`}
                                className="text-[9px] font-mono font-bold px-1.5 py-0.2 rounded-md bg-[#ECFDF5] text-[#059669] border border-[#A7F3D0]"
                              >
                                🎁 +{displayAmount(cardCashback)}
                              </span>
                            )}
                            {cycles.length > 1 && (
                              <span className="text-[9px] font-mono font-bold px-1.5 py-0.2 rounded-md bg-[#F5F3EF] text-[#78716C] border border-[#E6E2DA]">
                                {cycles.length} kỳ
                              </span>
                            )}
                          </div>

                          {/* Badge Hạn sao kê & Dòng phụ kỳ tới */}
                          <div className="flex flex-wrap items-center gap-1.5 mt-0.5 min-w-0">
                            {hasClosedDue && firstClosed && closedDueBadge ? (
                              <span
                                className={`text-[10px] font-medium px-1.5 py-0.2 rounded-md font-mono flex items-center gap-1 min-w-0 ${
                                  closedDueBadge.status === 'OVERDUE'
                                    ? 'bg-[#FEF2F2] text-[#B91C1C] border border-[#FCA5A5]'
                                    : closedDueBadge.status === 'DUE_SOON'
                                    ? 'bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A]'
                                    : 'bg-[#FAF9F6] text-[#78716C] border border-[#E6E2DA]'
                                }`}
                              >
                                <Calendar className="w-2.5 h-2.5 shrink-0" />
                                <span className="truncate">
                                  Hạn {formatShortDM(firstClosed.dueDate)} • {closedDueBadge.label}
                                </span>
                              </span>
                            ) : hasClosedZero && firstClosed ? (
                              <span className="text-[10px] font-medium px-1.5 py-0.2 rounded-md font-mono flex items-center gap-1 min-w-0 bg-[#ECFDF5] text-[#059669] border border-[#A7F3D0]">
                                <CheckCircle2 className="w-2.5 h-2.5 shrink-0" />
                                <span className="truncate">
                                  Cashback bù đủ kỳ chốt {formatShortDM(firstClosed.statementDate)}
                                </span>
                              </span>
                            ) : hasOpenCycles && firstOpen ? (
                              <span className="text-[10px] font-medium px-1.5 py-0.2 rounded-md font-mono flex items-center gap-1 min-w-0 bg-[#FAF9F6] text-[#0F3D39] border border-[#E6E2DA]">
                                <Calendar className="w-2.5 h-2.5 shrink-0" />
                                <span className="truncate">
                                  {firstOpen.status === 'CLOSING_TODAY'
                                    ? `Chốt hôm nay ${formatShortDM(firstOpen.statementDate)} • Hạn ${formatShortDM(firstOpen.dueDate)}`
                                    : `Chốt ${formatShortDM(firstOpen.statementDate)} • Chưa chốt`}
                                </span>
                              </span>
                            ) : (
                              <span className="text-[10px] font-medium px-1.5 py-0.2 rounded-md font-mono flex items-center gap-1 min-w-0 bg-[#ECFDF5] text-[#059669] border border-[#A7F3D0]">
                                <CheckCircle2 className="w-2.5 h-2.5 shrink-0" />
                                <span className="truncate">Đã tất toán</span>
                              </span>
                            )}

                            {nextCycleAmount > 0 && closedCycles.length > 0 && (
                              <span className="text-[10px] text-[#78716C] font-mono hidden sm:inline">
                                (+{displayAmount(nextCycleAmount)} kỳ hiện tại)
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Cột phải: Dư nợ & Mũi tên bung accordion */}
                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right">
                          <span
                            title={formatVND(primaryDisplayAmount)}
                            className={`text-xs sm:text-sm font-bold font-mono tabular-nums block ${
                              hasClosedDue
                                ? 'text-[#B45309]'
                                : hasAnyBalance
                                ? 'text-[#0F3D39]'
                                : 'text-[#059669]'
                            }`}
                          >
                            {displayAmount(primaryDisplayAmount)}
                          </span>
                          <p className="text-[9px] text-[#A8A29E]">
                            {closedCycles.length > 0
                              ? `${statementTxs.length} khoản đã chốt`
                              : hasOpenCycles
                              ? `${nextCycleTxs.length} khoản kỳ này`
                              : hasUnmatchedCashback
                              ? `${unmatchedCashbackTxs.length} hoàn kỳ khác`
                              : 'Đã tất toán'}
                          </p>
                        </div>

                        {/* Mũi tên bung accordion */}
                        <div className="text-[#A8A29E] p-1">
                          {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                        </div>
                      </div>
                    </div>

                    {/* Danh sách từng kỳ sao kê độc lập (Multi-Cycle) */}
                    {isExpanded && (
                      <div className="border-t border-[#F5F3EF] bg-[#FAF9F6]/80 px-3 py-2.5 animate-in fade-in duration-150 space-y-3">
                        {!hasAnyExpenses && !hasUnmatchedCashback ? (
                          <div className="py-2.5 text-center flex items-center justify-center gap-1.5 text-xs text-[#059669] font-medium">
                            <CheckCircle2 className="w-4 h-4" />
                            <span>Thẻ đã được tất toán toàn bộ</span>
                          </div>
                        ) : (
                          <>
                            {cycles.map((cycle) => {
                              const cycleDueBadge = formatDueDateBadge(cycle.dueDate);
                              const isClosedCycle = cycle.isClosed;

                              return (
                                <div
                                  key={cycle.cycleKey}
                                  className="rounded-xl border border-[#E6E2DA]/80 bg-white p-2.5 space-y-2 shadow-2xs"
                                >
                                  {/* Tiêu đề kỳ sao kê 2 dòng rõ ràng, chống đè chữ */}
                                  <div className="pb-1.5 border-b border-[#F5F3EF] space-y-1">
                                    <div className="flex items-center justify-between gap-2">
                                      <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                                        {isClosedCycle ? (
                                          <span className="w-2 h-2 rounded-full bg-[#B45309] shrink-0" />
                                        ) : (
                                          <Clock className="w-3 h-3 text-[#0F3D39] shrink-0" />
                                        )}
                                        <span
                                          className={`text-[11px] font-bold tracking-tight ${
                                            isClosedCycle ? 'text-[#B45309]' : 'text-[#0F3D39]'
                                          }`}
                                        >
                                          {isClosedCycle
                                            ? `Kỳ chốt ${formatDisplayDate(cycle.statementDate)}`
                                            : cycle.status === 'CLOSING_TODAY'
                                            ? `Kỳ chốt hôm nay (${formatShortDM(cycle.statementDate)})`
                                            : `Kỳ ${formatShortDM(cycle.startDate)} – ${formatShortDM(cycle.statementDate)}`}
                                        </span>

                                        {isClosedCycle ? (
                                          cycle.netAmount > 0 ? (
                                            <span
                                              className={`text-[9px] font-mono font-bold px-1.5 py-0.2 rounded-md border ${
                                                cycleDueBadge.status === 'OVERDUE'
                                                  ? 'bg-[#FEF2F2] text-[#B91C1C] border-[#FCA5A5]'
                                                  : cycleDueBadge.status === 'DUE_SOON'
                                                  ? 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
                                                  : 'bg-[#FAF9F6] text-[#78716C] border-[#E6E2DA]'
                                              }`}
                                            >
                                              {cycleDueBadge.label}
                                            </span>
                                          ) : (
                                            <span className="text-[9px] font-mono font-bold px-1.5 py-0.2 rounded-md bg-[#ECFDF5] text-[#059669] border border-[#A7F3D0]">
                                              Hoàn bù đủ
                                            </span>
                                          )
                                        ) : (
                                          <span className="text-[9px] font-mono font-semibold px-1.5 py-0.2 rounded-md bg-[#F5F3EF] text-[#78716C] border border-[#E6E2DA]">
                                            {cycle.status === 'CLOSING_TODAY' ? 'Chốt hôm nay' : 'Chưa chốt'}
                                          </span>
                                        )}
                                      </div>

                                      <span
                                        className={`text-xs font-mono font-bold shrink-0 tabular-nums ${
                                          isClosedCycle ? 'text-[#B45309]' : 'text-[#0F3D39]'
                                        }`}
                                      >
                                        {formatVND(cycle.netAmount)}
                                      </span>
                                    </div>

                                    <div className="flex items-center justify-between gap-2 text-[10px] text-[#78716C] flex-wrap">
                                      <span className="font-mono">
                                        GD: {formatShortDM(cycle.startDate)} – {formatDisplayDate(cycle.statementDate)} • Hạn {formatDisplayDate(cycle.dueDate)}
                                      </span>
                                      {cycle.cashbackAmount > 0 && (
                                        <span className="font-mono font-semibold text-[#059669] shrink-0">
                                          Chi {displayAmount(cycle.grossAmount)} − Hoàn {displayAmount(cycle.cashbackAmount)}
                                        </span>
                                      )}
                                    </div>
                                  </div>

                                  {/* Danh sách giao dịch chi tiêu & cashback của đúng kỳ này */}
                                  <div className="divide-y divide-[#F5F3EF]">
                                    {cycle.expenseTxs.map(renderCardTxRow)}
                                    {cycle.cashbackTxs.map((cb) => renderCardCashbackRow(cb))}
                                  </div>

                                  {/* Nút Quyết toán đích danh cho từng kỳ */}
                                  <div className="pt-1.5 border-t border-[#F5F3EF]">
                                    <button
                                      type="button"
                                      onClick={(e) => handleOpenSettleSheet(e, group, cycle.cycleKey)}
                                      className={`w-full min-h-[38px] py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 flex-wrap text-center leading-tight transition-all cursor-pointer active:scale-[0.99] ${
                                        isClosedCycle
                                          ? 'bg-[#0F3D39] hover:bg-[#134E48] text-white shadow-2xs'
                                          : 'bg-[#FAF9F6] hover:bg-[#E7EFEF] text-[#0F3D39] border border-[#0F3D39]/30'
                                      }`}
                                    >
                                      <Check className="w-3.5 h-3.5 stroke-[2.5] shrink-0" />
                                      <span>
                                        {isClosedCycle
                                          ? `Quyết toán kỳ ${formatShortDM(cycle.statementDate)} (${formatVND(cycle.netAmount)})`
                                          : `Trả trước kỳ ${formatShortDM(cycle.statementDate)} (${formatVND(cycle.netAmount)})`}
                                      </span>
                                    </button>
                                  </div>
                                </div>
                              );
                            })}

                            {/* Các khoản hoàn tiền thuộc kỳ không còn chi tiêu (tách biệt, không trừ nhầm sang kỳ khác) */}
                            {hasUnmatchedCashback && (
                              <div className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF5]/40 p-2.5 space-y-1.5">
                                <div className="flex items-center justify-between gap-2 pb-1 border-b border-[#A7F3D0]/60">
                                  <span className="text-[10px] font-bold text-[#065F46] uppercase tracking-wider flex items-center gap-1">
                                    <Gift className="w-3 h-3 text-[#059669] shrink-0" />
                                    <span>Hoàn tiền kỳ khác ({unmatchedCashbackTxs.length}) • Không trừ vào kỳ trên</span>
                                  </span>
                                </div>
                                <div className="divide-y divide-[#A7F3D0]/40">
                                  {unmatchedCashbackTxs.map((cb) => renderCardCashbackRow(cb, 'Kỳ khác'))}
                                </div>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* PHÂN KHU 2: HÓA ĐƠN & CHI TRẢ TRỰC TIẾP */}
        {hasDirectExpenses && (
          <div className={`space-y-2 ${hasCreditCards ? 'pt-2 border-t border-[#F5F3EF]' : ''}`}>
            {hasCreditCards && (
              <div className="flex items-center justify-between px-0.5">
                <span className="text-[11px] font-bold text-[#78716C] uppercase tracking-wider flex items-center gap-1.5">
                  <Receipt className="w-3.5 h-3.5 text-[#B45309]" />
                  Hóa đơn trực tiếp ({activePendingExpenses.length})
                </span>
                <span className="text-[11px] font-mono font-bold text-[#B45309]">
                  {displayAmount(totalPendingAmount)}
                </span>
              </div>
            )}

            <div className="divide-y divide-[#F5F3EF] border border-[#F5F3EF] rounded-2xl overflow-hidden bg-[#FAF9F6]/60">
              {activePendingExpenses.map((item) => {
                const dueBadge = formatDueDateBadge(item.dueDate);
                const isOverdue = dueBadge.status === 'OVERDUE';
                const isDueSoon = dueBadge.status === 'DUE_SOON';
                const cat = categories.find((c) => c.id === item.categoryId);

                return (
                  <div
                    key={item.id}
                    onClick={() => handleOpenItem(item)}
                    className="flex items-center justify-between gap-3 p-3 hover:bg-white transition-colors group cursor-pointer"
                  >
                    {/* Cột trái */}
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border border-[#E6E2DA]/80 bg-white shadow-2xs">
                        {renderCategoryIcon(cat?.icon, "w-4 h-4", cat?.color || (isOverdue ? '#DC2626' : '#B45309'))}
                      </span>

                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#1C1917] truncate group-hover:text-[#B45309] transition-colors">
                          {item.note || item.categoryName}
                        </p>

                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                          <span
                            className={`text-[10px] font-medium px-1.5 py-0.2 rounded-md font-mono flex items-center gap-1 ${
                              isOverdue
                                ? 'bg-[#FEF2F2] text-[#B91C1C] border border-[#FCA5A5]'
                                : isDueSoon
                                ? 'bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A]'
                                : 'bg-white text-[#78716C] border border-[#E6E2DA]'
                            }`}
                          >
                            <Calendar className="w-2.5 h-2.5" />
                            <span>{dueBadge.label}</span>
                          </span>

                          {item.goalName && (
                            <span className="text-[9px] font-mono px-1.5 py-0.2 rounded-full bg-[#ECFDF5] text-[#047857] flex items-center gap-0.5 max-w-[120px] truncate">
                              🎯 {item.goalName}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Cột phải */}
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        title={formatVND(item.amount)}
                        className="text-xs font-bold font-mono tabular-nums text-[#B45309]"
                      >
                        {displayAmount(item.amount)}
                      </span>

                      {/* Nút Xác nhận đã chi nhanh */}
                      <button
                        type="button"
                        onClick={(e) => handleQuickConfirmPaid(e, item)}
                        className="w-7 h-7 rounded-xl flex items-center justify-center text-[#059669] hover:text-white bg-[#ECFDF5] hover:bg-[#059669] border border-[#A7F3D0] transition-all shadow-2xs cursor-pointer active:scale-95"
                        title="Xác nhận đã thanh toán khoản này"
                      >
                        <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                      </button>

                      {/* Icon chỉnh sửa */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenItem(item);
                        }}
                        className="text-[#A8A29E] hover:text-[#0F3D39] p-1 rounded-lg hover:bg-[#F5F3EF] opacity-70 group-hover:opacity-100 transition-all cursor-pointer"
                        title="Chỉnh sửa chi tiết"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Modal Chỉnh sửa chi tiết hóa đơn rời */}
      <EditPendingExpenseModal
        isOpen={Boolean(selectedItem)}
        onClose={() => setSelectedItem(null)}
        pendingExpense={selectedItem}
      />

      {/* Bottom Sheet Xác nhận khoản chi nhanh 1-chạm */}
      <ConfirmPaidBottomSheet
        isOpen={Boolean(confirmingItem)}
        onClose={() => setConfirmingItem(null)}
        pendingExpense={confirmingItem}
      />

      {/* Bottom Sheet Quyết toán thẻ tín dụng 1-chạm */}
      {settlingGroup && (
        <SettleCreditCardBottomSheet
          isOpen={Boolean(settlingGroup)}
          onClose={() => setSettlingTarget(null)}
          card={settlingGroup.card}
          group={settlingGroup}
          initialCycleKey={settlingTarget?.cycleKey}
          transactions={settlingGroup.transactions}
          totalAmount={settlingGroup.totalAmount}
          dueDate={settlingGroup.closedCycles[0]?.dueDate || settlingGroup.currentDueDate}
        />
      )}

      {/* Modal Quản lý thẻ tín dụng gia đình */}
      <CardManagerModal
        isOpen={isCardManagerOpen}
        onClose={() => setIsCardManagerOpen(false)}
      />

      {/* Modal Chỉnh sửa giao dịch quẹt thẻ tín dụng */}
      {editingTransaction && (
        <EditTransactionModal
          isOpen={Boolean(editingTransaction)}
          onClose={() => setEditingTransaction(null)}
          transaction={editingTransaction}
        />
      )}

      {/* Bottom Sheet Lịch sử quyết toán thẻ tín dụng */}
      <SettlementHistoryBottomSheet
        isOpen={isHistoryOpen}
        onClose={() => setIsHistoryOpen(false)}
      />

      {/* Modal Nhập hóa đơn từ AI */}
      <AIBatchImportModal
        isOpen={isAIModalOpen}
        onClose={() => setIsAIModalOpen(false)}
        initialPurpose="PENDING"
      />
    </>
  );
};
