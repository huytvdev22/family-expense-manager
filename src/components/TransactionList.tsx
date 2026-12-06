import React, { useState, useMemo, useEffect } from 'react';
import { Trash2, Receipt, Calendar, Pencil, ChevronDown, ChevronRight, ChevronsUpDown, Sparkles } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatVND, formatCompactVND, formatDateLabel, formatDisplayDate } from '../utils/currency';
import { playActionClick } from '../utils/audio';
import { triggerHaptic } from '../utils/haptics';
import type { Transaction } from '../types';
import { useToast } from './Toast';
import { EditTransactionModal } from './EditTransactionModal';
import { AIBatchImportModal } from './AIBatchImportModal';
import { AI_DRAFT_CHANGED_EVENT, loadAIBatchDraft } from '../utils/aiDraftStorage';

export const TransactionList: React.FC = () => {
  const { transactions, removeTransaction, compactCurrency, defaultCollapseDays, activeHousehold } = useApp();
  const { showToast } = useToast();
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [isAIModalOpen, setIsAIModalOpen] = useState<boolean>(false);
  const [hasAIDraft, setHasAIDraft] = useState<boolean>(() => Boolean(loadAIBatchDraft(activeHousehold?.id)));

  useEffect(() => {
    const syncDraftStatus = () => {
      setHasAIDraft(Boolean(loadAIBatchDraft(activeHousehold?.id)));
    };
    syncDraftStatus();
    window.addEventListener(AI_DRAFT_CHANGED_EVENT, syncDraftStatus);
    window.addEventListener('storage', syncDraftStatus);
    return () => {
      window.removeEventListener(AI_DRAFT_CHANGED_EVENT, syncDraftStatus);
      window.removeEventListener('storage', syncDraftStatus);
    };
  }, [activeHousehold?.id]);

  // Lưu danh sách các ngày đang bị thu gọn (date: "YYYY-MM-DD")
  const [collapsedDates, setCollapsedDates] = useState<Set<string>>(new Set());

  // Nhóm giao dịch theo ngày (date: "YYYY-MM-DD")
  const groupedTransactions = useMemo(() => {
    const groups: Record<string, Transaction[]> = {};

    transactions.forEach((tx) => {
      const dateKey = tx.date;
      if (!groups[dateKey]) {
        groups[dateKey] = [];
      }
      groups[dateKey].push(tx);
    });

    // Sắp xếp các ngày giảm dần
    const sortedDates = Object.keys(groups).sort((a, b) => b.localeCompare(a));
    return sortedDates.map((date) => {
      const items = groups[date];
      const dayExpense = items.reduce((sum, item) => sum + (item.type === 'EXPENSE' ? item.amount : 0), 0);
      const dayIncome = items.reduce((sum, item) => sum + (item.type === 'INCOME' ? item.amount : 0), 0);

      return {
        date,
        items,
        dayExpense,
        dayIncome
      };
    });
  }, [transactions]);

  // Khởi tạo trạng thái thu gọn theo cấu hình defaultCollapseDays khi danh sách ngày thay đổi
  useEffect(() => {
    if (defaultCollapseDays) {
      const allDates = new Set(groupedTransactions.map((g) => g.date));
      setCollapsedDates(allDates);
    } else {
      setCollapsedDates(new Set());
    }
  }, [defaultCollapseDays, groupedTransactions.length]);

  // Đóng/mở 1 ngày cụ thể
  const toggleDateCollapse = (date: string) => {
    playActionClick();
    triggerHaptic(10);
    setCollapsedDates((prev) => {
      const next = new Set(prev);
      if (next.has(date)) {
        next.delete(date);
      } else {
        next.add(date);
      }
      return next;
    });
  };

  // Đóng/mở tất cả các ngày cùng lúc
  const isAllCollapsed = groupedTransactions.length > 0 && groupedTransactions.every((g) => collapsedDates.has(g.date));
  const handleToggleAll = () => {
    playActionClick();
    triggerHaptic(10);
    if (isAllCollapsed) {
      setCollapsedDates(new Set());
    } else {
      setCollapsedDates(new Set(groupedTransactions.map((g) => g.date)));
    }
  };

  // Hàm định dạng số tiền theo cấu hình compactCurrency
  const displayAmount = (amount: number) => {
    return compactCurrency ? formatCompactVND(amount) : formatVND(amount);
  };

  const handleDelete = async (tx: Transaction) => {
    const typeLabel = tx.type === 'INCOME' ? 'khoản thu' : 'khoản chi';
    if (window.confirm(`Xóa ${typeLabel} "${tx.note || tx.categoryName}" (${formatVND(tx.amount)})?`)) {
      playActionClick();
      triggerHaptic(15);
      await removeTransaction(tx);
      showToast(`Đã xóa ${typeLabel} "${tx.note || tx.categoryName}"`, 'info');
    }
  };

  if (transactions.length === 0) {
    return (
      <>
        <section className="bg-white border border-[#E6E2DA] rounded-3xl p-8 text-center shadow-sm space-y-3">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-[#F5F3EF] flex items-center justify-center text-[#78716C] mb-1">
            <Receipt className="w-6 h-6 stroke-[1.5]" />
          </div>
          <h3 className="text-sm font-semibold text-[#1C1917]">Sổ cái đang trống</h3>
          <p className="text-xs text-[#78716C] mt-1 max-w-sm mx-auto leading-relaxed">
            Chưa có khoản chi tiêu hoặc thu nhập nào được ghi nhận trong tháng này. Hãy chạm bàn phím để ghi lại hoặc dán giao dịch từ AI nhé!
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={() => {
                playActionClick();
                triggerHaptic(10);
                setIsAIModalOpen(true);
              }}
              className="px-4 py-2.5 bg-[#0F3D39] text-white text-xs font-semibold rounded-xl hover:bg-[#174E4A] transition-all cursor-pointer shadow-xs inline-flex items-center gap-1.5 active:scale-95"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#FEF3C7]" />
              <span>Nhập nhanh từ AI</span>
              {hasAIDraft && (
                <span className="ml-0.5 px-1.5 py-0.5 rounded-full bg-[#FEF3C7] text-[#92400E] text-[9px] font-bold leading-none">
                  Nháp
                </span>
              )}
            </button>
          </div>
        </section>

        <AIBatchImportModal
          isOpen={isAIModalOpen}
          onClose={() => setIsAIModalOpen(false)}
        />
      </>
    );
  }

  return (
    <section className="bg-white border border-[#E6E2DA] rounded-3xl p-5 shadow-sm">
      <div className="flex items-center justify-between mb-4 pb-2 border-b border-[#F5F3EF] flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <Receipt className="w-4 h-4 text-[#0F3D39]" />
          <h2 className="text-xs uppercase tracking-wider font-semibold text-[#78716C]">
            thu chi gần đây
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              playActionClick();
              triggerHaptic(10);
              setIsAIModalOpen(true);
            }}
            className="flex items-center gap-1 text-[11px] font-bold text-[#0F3D39] hover:text-[#174E4A] cursor-pointer bg-[#E7EFEF] hover:bg-[#D8E6E4] border border-[#0F3D39]/20 px-2.5 py-1 rounded-xl transition-all shadow-2xs active:scale-95"
            title="Nhập hàng loạt giao dịch từ ChatGPT, Gemini..."
          >
            <Sparkles className="w-3 h-3 text-[#B45309]" />
            <span>Nhập từ AI</span>
            {hasAIDraft && (
              <span className="ml-0.5 px-1.5 py-0.5 rounded-full bg-[#FEF3C7] text-[#92400E] border border-[#F59E0B]/30 text-[9px] font-bold leading-none">
                Nháp
              </span>
            )}
          </button>

          {groupedTransactions.length > 0 && (
            <button
              type="button"
              onClick={handleToggleAll}
              className="flex items-center gap-1 text-[11px] font-semibold text-[#0F3D39] hover:underline cursor-pointer bg-[#FAF9F6] hover:bg-white border border-[#E6E2DA] px-2 py-0.5 rounded-lg transition-all shadow-2xs active:scale-95"
              title={isAllCollapsed ? 'Mở rộng tất cả các ngày' : 'Thu gọn tất cả các ngày'}
            >
              <ChevronsUpDown className="w-3 h-3 text-[#0F3D39]" />
              <span>{isAllCollapsed ? 'Mở rộng' : 'Thu gọn'}</span>
            </button>
          )}
          <span className="text-xs font-mono text-[#78716C]">
            {transactions.length} giao dịch
          </span>
        </div>
      </div>

      <div className="space-y-3">
        {groupedTransactions.map(({ date, items, dayExpense, dayIncome }) => {
          const isCollapsed = collapsedDates.has(date);
          return (
            <div key={date} className="space-y-1.5">
              {/* Header ngày tương tác bấm để đóng / mở */}
              <button
                type="button"
                onClick={() => toggleDateCollapse(date)}
                className="w-full flex items-center justify-between text-xs font-medium text-[#78716C] px-2 py-1.5 rounded-xl hover:bg-[#FAF9F6] transition-colors cursor-pointer group select-none text-left"
              >
                <div className="flex items-center gap-1.5 font-semibold text-[#1C1917] min-w-0">
                  <span className="w-4 h-4 rounded flex items-center justify-center text-[#78716C] group-hover:text-[#0F3D39] transition-transform shrink-0">
                    {isCollapsed ? (
                      <ChevronRight className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </span>
                  <Calendar className="w-3.5 h-3.5 text-[#A8A29E] shrink-0" />
                  <span className="truncate">{formatDateLabel(date)}</span>
                  <span className="text-[10px] font-mono font-normal text-[#A8A29E]">
                    ({items.length})
                  </span>
                </div>

                <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums shrink-0">
                  {dayIncome > 0 && (
                    <span
                      className="text-[#059669] font-medium"
                      title={`Tổng thu: ${formatVND(dayIncome)}`}
                    >
                      +{displayAmount(dayIncome)}
                    </span>
                  )}
                  <span title={`Tổng chi: ${formatVND(dayExpense)}`}>
                    Chi: {displayAmount(dayExpense)}
                  </span>
                </div>
              </button>

              {/* Danh sách các khoản trong ngày (ẩn khi isCollapsed) */}
              {!isCollapsed && (
                <div className="divide-y divide-[#F5F3EF] border border-[#F5F3EF] rounded-2xl overflow-hidden bg-[#FAF9F6]/50 animate-in fade-in duration-150">
                  {items.map((tx) => {
                    const isIncome = tx.type === 'INCOME';
                    return (
                      <div
                        key={tx.id}
                        onClick={() => {
                          playActionClick();
                          triggerHaptic(10);
                          setEditingTx(tx);
                        }}
                        className="flex items-center justify-between gap-3 p-3 hover:bg-white transition-colors group cursor-pointer"
                      >
                        {/* Cột trái: Tên khoản chi / thu, danh mục, người chi / nhận */}
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`w-2 h-2 rounded-full shrink-0 ${isIncome ? 'bg-[#10B981]' : 'bg-[#0F3D39]'
                              }`}
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-[#1C1917] truncate group-hover:text-[#0F3D39] transition-colors">
                              {tx.note || tx.categoryName}
                            </p>
                            <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                              <span className="text-[10px] text-[#78716C] truncate">
                                {tx.categoryName}
                              </span>
                              <span className="text-[#D3CDC2] text-[10px]">•</span>
                              <span
                                className={`text-[9px] font-mono px-1.5 py-0.2 rounded-full font-medium ${isIncome
                                    ? 'bg-[#ECFDF5] text-[#047857]'
                                    : tx.paidBy === 'Chồng'
                                      ? 'bg-[#E7EFEF] text-[#0F3D39]'
                                      : 'bg-[#FEF3C7] text-[#B45309]'
                                  }`}
                              >
                                {isIncome ? `${tx.paidBy} nhận` : tx.paidBy}
                              </span>

                              {/* Nhãn phân loại Trả gốc / Trả lãi khi là khoản nợ */}
                              {(tx.debtPaymentType || tx.categoryId === 'cat_debt' || tx.categoryName?.toLowerCase().includes('nợ')) && (
                                <>
                                  <span className="text-[#D3CDC2] text-[10px]">•</span>
                                  <span
                                    title={tx.debtPaymentType === 'INTEREST' ? `Trả tiền lãi${tx.goalName ? ` cho "${tx.goalName}"` : ''} (Không trừ dư nợ gốc)` : `Trả nợ gốc${tx.goalName ? ` cho "${tx.goalName}"` : ''}`}
                                    className={`text-[9px] font-mono font-bold px-1.5 py-0.2 rounded-md border ${
                                      tx.debtPaymentType === 'INTEREST'
                                        ? 'bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]'
                                        : 'bg-[#E7EFEF] text-[#0F3D39] border-[#0F3D39]/20'
                                    }`}
                                  >
                                    {tx.debtPaymentType === 'INTEREST' ? 'Trả lãi' : 'Trả gốc'}
                                  </span>
                                </>
                              )}

                              {/* Nhãn trạng thái quyết toán thẻ tín dụng, Ngày quyết toán & Hoàn tiền Cashback */}
                              {tx.isCashback ? (
                                <>
                                  <span className="text-[#D3CDC2] text-[10px]">•</span>
                                  <span
                                    title={`Khoản tiền hoàn (Cashback) từ thẻ ${tx.cardName || 'Tín dụng'}`}
                                    className="text-[9px] font-mono font-bold px-1.5 py-0.2 rounded-md bg-[#ECFDF5] text-[#059669] border border-[#A7F3D0] flex items-center gap-0.5"
                                  >
                                    <span>🎁 Cashback {tx.cardName || 'Thẻ'}</span>
                                  </span>
                                </>
                              ) : tx.paymentMethod === 'CREDIT_CARD' ? (
                                <>
                                  <span className="text-[#D3CDC2] text-[10px]">•</span>
                                  {tx.isSettled ? (
                                    <span
                                      title={tx.settledAt ? `Đã quyết toán ngày ${formatDisplayDate(tx.settledAt)}${tx.settledBy ? ` bởi ${tx.settledBy}` : ''}` : 'Đã tất toán sao kê'}
                                      className="text-[9px] font-mono font-medium px-1.5 py-0.2 rounded-md bg-[#ECFDF5] text-[#059669] border border-[#A7F3D0]/60 flex items-center gap-0.5"
                                    >
                                      <span>✓ Đã tất toán</span>
                                      {tx.settledAt && (
                                        <span className="font-bold opacity-90">
                                          ({tx.settledAt.substring(8, 10)}/{tx.settledAt.substring(5, 7)})
                                        </span>
                                      )}
                                    </span>
                                  ) : (
                                    <span
                                      title="Khoản quẹt thẻ đang chờ đến kỳ sao kê quyết toán"
                                      className="text-[9px] font-mono font-medium px-1.5 py-0.2 rounded-md bg-[#FEF3C7] text-[#B45309] border border-[#FDE68A]/60"
                                    >
                                      ⏳ Chờ sao kê
                                    </span>
                                  )}
                                </>
                              ) : null}
                            </div>
                          </div>
                        </div>

                        {/* Cột phải: Số tiền thẳng hàng & Nút sửa, xóa */}
                        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                          <span
                            title={formatVND(tx.amount)}
                            className={`text-xs font-semibold font-mono tabular-nums ${isIncome ? 'text-[#047857] font-bold' : 'text-[#1C1917]'
                              }`}
                          >
                            {isIncome ? `+ ${displayAmount(tx.amount)}` : displayAmount(tx.amount)}
                          </span>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              playActionClick();
                              triggerHaptic(10);
                              setEditingTx(tx);
                            }}
                            className="text-[#A8A29E] hover:text-[#0F3D39] p-1 rounded-lg hover:bg-[#F5F3EF] opacity-70 group-hover:opacity-100 transition-all cursor-pointer"
                            title={`Sửa ${isIncome ? 'thu nhập' : 'khoản chi'}`}
                            aria-label={`Chỉnh sửa ${tx.note || tx.categoryName}`}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDelete(tx);
                            }}
                            className="text-[#A8A29E] hover:text-[#E11D48] p-1 rounded-lg hover:bg-[#FFF1F2] opacity-70 group-hover:opacity-100 transition-all cursor-pointer"
                            title={`Xóa ${isIncome ? 'thu nhập' : 'khoản chi'}`}
                            aria-label={`Xóa ${tx.note || tx.categoryName}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Modal chỉnh sửa giao dịch */}
      <EditTransactionModal
        isOpen={Boolean(editingTx)}
        onClose={() => setEditingTx(null)}
        transaction={editingTx}
      />

      {/* Modal Nhập hàng loạt từ AI */}
      <AIBatchImportModal
        isOpen={isAIModalOpen}
        onClose={() => setIsAIModalOpen(false)}
      />
    </section>
  );
};
