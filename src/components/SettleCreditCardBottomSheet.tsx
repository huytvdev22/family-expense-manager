import React, { useState, useEffect } from 'react';
import { Check, Calendar, CreditCard as CardIcon, ReceiptText, ShieldCheck, Gift, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatVND, getLocalDateString, formatDisplayDate } from '../utils/currency';
import { playActionClick } from '../utils/audio';
import { triggerHaptic } from '../utils/haptics';
import { BottomSheet } from './BottomSheet';
import type { CreditCard, Transaction, UnsettledCardGroup } from '../types';

interface SettleCreditCardBottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
  card: CreditCard | null;
  group?: UnsettledCardGroup | null;
  initialCycleKey?: string;
  transactions?: Transaction[];
  totalAmount?: number;
  dueDate?: string;
}

const CASHBACK_PRESETS = [100000, 200000, 300000, 500000];

export const SettleCreditCardBottomSheet: React.FC<SettleCreditCardBottomSheetProps> = ({
  isOpen,
  onClose,
  card,
  group,
  initialCycleKey,
  transactions = [],
  totalAmount = 0,
  dueDate = ''
}) => {
  const { settleCard, userRole } = useApp();

  const [paidBy, setPaidBy] = useState<'Chồng' | 'Vợ'>('Chồng');
  const [paidDate, setPaidDate] = useState<string>(getLocalDateString());
  const [selectedTarget, setSelectedTarget] = useState<string>('ALL');
  const [cashbackRaw, setCashbackRaw] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  useEffect(() => {
    if (card && isOpen) {
      setPaidBy(userRole || 'Chồng');
      setPaidDate(getLocalDateString());
      setCashbackRaw('');
      const matchedInitial = initialCycleKey && group?.cycles.some((c) => c.cycleKey === initialCycleKey)
        ? initialCycleKey
        : undefined;
      const defaultCycle = matchedInitial || group?.closedCycles[0]?.cycleKey || group?.cycles[0]?.cycleKey;
      setSelectedTarget(defaultCycle || 'ALL');
    }
  }, [card?.id, userRole, isOpen, initialCycleKey]);

  if (!card) return null;

  const cycles = group?.cycles || [];
  const selectedCycle = selectedTarget !== 'ALL'
    ? cycles.find((c) => c.cycleKey === selectedTarget) || cycles[0]
    : undefined;
  const isSettlingAll = selectedTarget === 'ALL' || !selectedCycle;

  const grossAmount = !isSettlingAll && selectedCycle
    ? selectedCycle.grossAmount
    : (group?.totalGrossAmount ?? totalAmount);

  const activeTxs = !isSettlingAll && selectedCycle
    ? selectedCycle.expenseTxs
    : (group?.transactions ?? transactions);

  const activeDueDate = !isSettlingAll && selectedCycle
    ? selectedCycle.dueDate
    : (group?.closedCycles[0]?.dueDate || group?.currentDueDate || dueDate);

  const appliedCashbackTxs = !isSettlingAll && selectedCycle
    ? selectedCycle.cashbackTxs
    : (group ? group.cycles.flatMap((c) => c.cashbackTxs) : []);

  const appliedCashbackAmount = appliedCashbackTxs.reduce((sum, t) => sum + t.amount, 0);
  const extraCashbackAmount = parseInt(cashbackRaw.replace(/\D/g, ''), 10) || 0;
  const totalCashbackApplied = appliedCashbackAmount + extraCashbackAmount;
  const netAmount = Math.max(0, grossAmount - totalCashbackApplied);

  const formatShortDM = (ymd: string) => {
    if (!ymd || ymd.length < 10) return ymd;
    return `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
  };

  const handleCashbackInput = (val: string) => {
    const digits = val.replace(/\D/g, '');
    setCashbackRaw(digits);
  };

  const formattedCashbackInput = extraCashbackAmount > 0
    ? new Intl.NumberFormat('vi-VN').format(extraCashbackAmount)
    : '';

  const handleConfirm = async () => {
    try {
      setIsSubmitting(true);
      await settleCard(
        card.id,
        paidBy,
        isSettlingAll ? 'ALL' : 'CYCLE',
        paidDate,
        extraCashbackAmount > 0 ? extraCashbackAmount : undefined,
        appliedCashbackTxs.map((t) => t.id),
        !isSettlingAll && selectedCycle ? selectedCycle.cycleKey : undefined
      );
      onClose();
    } catch (err) {
      console.error('Lỗi khi quyết toán thẻ:', err);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={`Quyết toán sao kê ${card.name}`}
      subtitle={`${card.name} •••• ${card.last4Digits}`}
      icon={
        <div
          className="w-9 h-9 rounded-xl flex items-center justify-center text-white shadow-2xs font-bold shrink-0"
          style={{ backgroundColor: card.color || '#0F3D39' }}
        >
          <CardIcon className="w-4 h-4 stroke-[2.5]" />
        </div>
      }
      maxHeight="max-h-[92dvh] sm:max-h-[88vh]"
      footer={
        <div className="p-3 sm:p-4 flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              playActionClick();
              onClose();
            }}
            disabled={isSubmitting}
            className="flex-1 min-h-[44px] py-3 rounded-2xl border border-[#E6E2DA] text-xs font-semibold text-[#78716C] hover:bg-[#F5F3EF] transition-all cursor-pointer flex items-center justify-center"
          >
            Đóng
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={isSubmitting || activeTxs.length === 0}
            className="flex-2 min-h-[44px] py-3 rounded-2xl bg-[#0F3D39] text-white text-xs font-bold hover:bg-[#134E48] shadow-sm flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
          >
            <Check className="w-4 h-4 stroke-[2.5] shrink-0" />
            <span className="truncate">
              {isSubmitting
                ? 'Đang quyết toán...'
                : totalCashbackApplied > 0
                ? `Xác nhận trả (${formatVND(netAmount)})`
                : `Xác nhận đã trả (${formatVND(grossAmount)})`}
            </span>
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Card Tóm tắt Dư nợ & Khấu trừ Cashback */}
        <div
          className="rounded-2xl p-4 text-white shadow-sm relative overflow-hidden flex flex-col justify-between"
          style={{
            background: `linear-gradient(135deg, ${card.color || '#0F3D39'}, #1C1917)`
          }}
        >
          {/* Họa tiết trang trí chìm */}
          <div className="absolute -right-4 -bottom-6 opacity-15 pointer-events-none">
            <CardIcon className="w-28 h-28 text-white" />
          </div>

          <div className="flex items-center justify-between text-xs opacity-90 mb-2">
            <span className="font-semibold uppercase tracking-wider">{card.name}</span>
            <span className="font-mono bg-white/20 px-2 py-0.5 rounded-md text-[10px]">
              •••• {card.last4Digits}
            </span>
          </div>

          <div className="my-1">
            <p className="text-[11px] opacity-80 uppercase tracking-wider">
              {totalCashbackApplied > 0
                ? 'Số tiền thực trả (Sau khi trừ Cashback)'
                : !isSettlingAll && selectedCycle
                ? selectedCycle.isClosed
                  ? `Dư nợ kỳ chốt ${formatShortDM(selectedCycle.statementDate)}`
                  : `Dư nợ kỳ ${formatShortDM(selectedCycle.startDate)} – ${formatShortDM(selectedCycle.statementDate)}`
                : 'Tổng dư nợ quyết toán'}
            </p>
            <p className="text-2xl sm:text-3xl font-bold font-mono tracking-tight tabular-nums mt-0.5">
              {formatVND(netAmount)}
            </p>

            {totalCashbackApplied > 0 && (
              <div className="flex items-center gap-2 mt-1.5 text-[11px] font-mono flex-wrap">
                <span className="opacity-75 line-through">{formatVND(grossAmount)}</span>
                <span className="bg-[#059669] text-white px-2 py-0.5 rounded-md font-bold">
                  🎁 Hoàn tiền: -{formatVND(totalCashbackApplied)}
                </span>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between text-[11px] opacity-85 pt-2 border-t border-white/15 gap-2 flex-wrap">
            <span>
              {!isSettlingAll && selectedCycle
                ? `GD: ${formatShortDM(selectedCycle.startDate)} – ${formatDisplayDate(selectedCycle.statementDate)} • Hạn: ${formatDisplayDate(activeDueDate)}`
                : `Hạn sao kê: ${formatDisplayDate(activeDueDate)}`}
            </span>
            <span>{activeTxs.length} khoản quẹt</span>
          </div>
        </div>

        {/* Bộ chọn Đích danh kỳ sao kê hoặc Tất toán toàn bộ */}
        {cycles.length > 1 && (
          <div>
            <label className="block text-[11px] font-semibold text-[#78716C] mb-1.5 uppercase tracking-wider">
              Chọn kỳ sao kê thanh toán
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 bg-[#F5F3EF] p-1.5 rounded-2xl border border-[#E6E2DA]">
              {cycles.map((c) => {
                const isSelected = selectedTarget === c.cycleKey;
                return (
                  <button
                    key={c.cycleKey}
                    type="button"
                    onClick={() => {
                      playActionClick();
                      setSelectedTarget(c.cycleKey);
                    }}
                    className={`py-2 px-3 rounded-xl text-xs transition-all cursor-pointer text-left ${
                      isSelected
                        ? 'bg-[#0F3D39] text-white shadow-2xs font-bold'
                        : 'bg-white/70 text-[#78716C] hover:text-[#1C1917]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="font-semibold truncate">
                        {c.isClosed ? `Kỳ chốt ${formatShortDM(c.statementDate)}` : `Kỳ ${formatShortDM(c.startDate)} – ${formatShortDM(c.statementDate)}`}
                      </span>
                      <span
                        className={`text-[9px] px-1.5 py-0.2 rounded-md shrink-0 ${
                          isSelected
                            ? 'bg-white/20 text-white'
                            : c.isClosed
                            ? 'bg-[#FEF3C7] text-[#B45309]'
                            : 'bg-[#F5F3EF] text-[#78716C]'
                        }`}
                      >
                        {c.isClosed ? 'Đã chốt' : 'Chưa chốt'}
                      </span>
                    </div>
                    <div className={`text-[11px] font-mono font-bold mt-0.5 ${isSelected ? 'text-[#A7F3D0]' : c.isClosed ? 'text-[#B45309]' : 'text-[#0F3D39]'}`}>
                      {formatVND(c.netAmount)}
                    </div>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  playActionClick();
                  setSelectedTarget('ALL');
                }}
                className={`sm:col-span-2 py-2 px-3 rounded-xl text-xs transition-all cursor-pointer flex items-center justify-between gap-2 ${
                  selectedTarget === 'ALL'
                    ? 'bg-[#0F3D39] text-white shadow-2xs font-bold'
                    : 'bg-white/70 text-[#78716C] hover:text-[#1C1917]'
                }`}
              >
                <span className="font-semibold">Tất toán toàn bộ ({cycles.length} kỳ)</span>
                <span className={`text-[11px] font-mono font-bold ${selectedTarget === 'ALL' ? 'text-[#A7F3D0]' : 'text-[#1C1917]'}`}>
                  {formatVND(group!.totalAmount)}
                </span>
              </button>
            </div>
          </div>
        )}

        {/* Khối Tiền hoàn thẻ / Cashback của đúng kỳ đang chọn */}
        <div className="bg-[#FAF9F6] border border-[#E6E2DA] rounded-2xl p-3 space-y-2.5">
          {appliedCashbackTxs.length > 0 && (
            <div className="bg-[#ECFDF5] border border-[#A7F3D0] rounded-xl p-2.5 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-bold text-[#065F46]">
                <span className="flex items-center gap-1">
                  <Gift className="w-3.5 h-3.5 text-[#059669]" />
                  Hoàn tiền kỳ này được cấn trừ ({appliedCashbackTxs.length})
                </span>
                <span className="font-mono">-{formatVND(appliedCashbackAmount)}</span>
              </div>
              <div className="space-y-1 max-h-24 overflow-y-auto">
                {appliedCashbackTxs.map((cb) => (
                  <div key={cb.id} className="flex items-center justify-between text-[10px] text-[#047857]">
                    <span className="truncate pr-2">• {cb.note || 'Hoàn tiền thẻ'} ({formatDisplayDate(cb.date)})</span>
                    <span className="font-mono font-bold shrink-0">-{formatVND(cb.amount)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between">
            <label className="text-[11px] font-bold text-[#0F3D39] uppercase tracking-wider flex items-center gap-1.5">
              <Gift className="w-3.5 h-3.5 text-[#059669]" />
              <span>Thêm hoàn tiền mới phát sinh (nếu chưa ghi nhận)</span>
            </label>
            {extraCashbackAmount > 0 && (
              <button
                type="button"
                onClick={() => {
                  playActionClick();
                  setCashbackRaw('');
                }}
                className="text-[10px] text-[#78716C] hover:text-[#DC2626] flex items-center gap-0.5 cursor-pointer"
              >
                <X className="w-3 h-3" />
                <span>Xóa</span>
              </button>
            )}
          </div>

          <div className="relative flex items-center">
            <input
              type="text"
              inputMode="numeric"
              value={formattedCashbackInput}
              onChange={(e) => handleCashbackInput(e.target.value)}
              placeholder="Chỉ nhập nếu có cashback mới chưa ghi vào sổ..."
              className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-[#E6E2DA] bg-white text-xs font-mono font-bold text-[#059669] placeholder:font-sans placeholder:font-normal placeholder:text-[#A8A29E] focus:outline-none focus:border-[#059669] transition-colors"
            />
            <span className="absolute right-3.5 text-xs font-mono font-bold text-[#78716C] pointer-events-none">
              ₫
            </span>
          </div>

          {/* Các mức Cashback gợi ý 1-chạm */}
          <div className="flex items-center gap-1.5 flex-wrap">
            {CASHBACK_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  playActionClick();
                  triggerHaptic(6);
                  setCashbackRaw(String(preset));
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold border transition-all cursor-pointer ${
                  extraCashbackAmount === preset
                    ? 'bg-[#059669] text-white border-[#059669] shadow-2xs'
                    : 'bg-white text-[#78716C] border-[#E6E2DA] hover:border-[#059669] hover:text-[#059669]'
                }`}
              >
                +{preset / 1000}k
              </button>
            ))}
          </div>

          {extraCashbackAmount > 0 && (
            <p className="text-[11px] text-[#059669] font-medium leading-relaxed">
              ✓ Hệ thống sẽ ghi nhận thêm giao dịch thu nhập <strong>+{formatVND(extraCashbackAmount)}</strong> vào danh mục <strong>Hoàn tiền & Ưu đãi thẻ</strong> và cấn trừ vào đợt này.
            </p>
          )}

          {totalCashbackApplied > grossAmount && grossAmount > 0 && (
            <p className="text-[11px] text-[#B45309] font-medium leading-relaxed">
              ⚠️ Tổng hoàn tiền ({formatVND(totalCashbackApplied)}) lớn hơn chi tiêu kỳ này ({formatVND(grossAmount)}), số tiền thực trả được tính là 0 ₫.
            </p>
          )}
        </div>

        {/* Bộ chọn Người thanh toán & Ngày thanh toán */}
        <div className="grid grid-cols-2 gap-3">
          {/* Ai đã thanh toán */}
          <div>
            <label className="block text-[11px] font-semibold text-[#78716C] mb-1.5 uppercase tracking-wider">
              Ai thanh toán?
            </label>
            <div className="bg-[#F5F3EF] border border-[#E6E2DA] rounded-2xl p-1 flex shadow-2xs">
              <button
                type="button"
                onClick={() => setPaidBy('Chồng')}
                className={`flex-1 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  paidBy === 'Chồng'
                    ? 'bg-[#0F3D39] text-white shadow-2xs font-bold'
                    : 'text-[#78716C] hover:text-[#1C1917]'
                }`}
              >
                Chồng
              </button>
              <button
                type="button"
                onClick={() => setPaidBy('Vợ')}
                className={`flex-1 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  paidBy === 'Vợ'
                    ? 'bg-[#B45309] text-white shadow-2xs font-bold'
                    : 'text-[#78716C] hover:text-[#1C1917]'
                }`}
              >
                Vợ
              </button>
            </div>
          </div>

          {/* Ngày thanh toán */}
          <div>
            <label className="block text-[11px] font-semibold text-[#78716C] mb-1.5 uppercase tracking-wider">
              Ngày thanh toán
            </label>
            <div className="relative w-full min-w-0 flex items-center justify-between px-3.5 py-2.5 rounded-2xl border border-[#E6E2DA] bg-[#FAF9F6] text-xs font-mono text-[#1C1917] shadow-2xs hover:border-[#0F3D39] transition-colors">
              <div className="flex items-center gap-1.5 min-w-0">
                <Calendar className="w-3.5 h-3.5 text-[#0F3D39] shrink-0" />
                <span className="font-bold text-[#1C1917] tabular-nums tracking-tight">
                  {formatDisplayDate(paidDate)}
                </span>
              </div>
              <span className="text-[10px] text-[#A8A29E] font-sans shrink-0">
                Đổi ▾
              </span>
              <input
                type="date"
                value={paidDate}
                onChange={(e) => setPaidDate(e.target.value)}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                required
              />
            </div>
          </div>
        </div>

        {/* Dòng giải thích phương án hạch toán */}
        <div className="bg-[#FAF9F6] border border-[#E6E2DA] rounded-2xl p-3 text-xs text-[#78716C] flex items-start gap-2 leading-relaxed">
          <ShieldCheck className="w-4 h-4 text-[#0F3D39] shrink-0 mt-0.5" />
          <p>
            Các khoản chi quẹt thẻ đã được tính vào ngân sách chi tiêu tháng lúc phát sinh. Bấm xác nhận sẽ chuyển trạng thái sang <strong>Đã tất toán sao kê</strong> từ tài khoản của người chi.
          </p>
        </div>

        {/* Danh sách các khoản quẹt được chọn thanh toán */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-[#1C1917] flex items-center gap-1.5">
              <ReceiptText className="w-3.5 h-3.5 text-[#78716C]" />
              Khoản quẹt thanh toán đợt này ({activeTxs.length})
            </span>
            <span className="text-xs font-mono font-bold text-[#0F3D39]">
              {formatVND(grossAmount)}
            </span>
          </div>

          <div className="divide-y divide-[#F5F3EF] border border-[#E6E2DA] rounded-2xl overflow-hidden bg-[#FAF9F6] max-h-48 overflow-y-auto">
            {activeTxs.length === 0 ? (
              <div className="p-3 text-center text-xs text-[#A8A29E]">
                Không có giao dịch quẹt thẻ nào đang chờ quyết toán.
              </div>
            ) : (
              activeTxs.map((tx) => (
                <div key={tx.id} className="flex items-center justify-between p-2.5 text-xs">
                  <div className="min-w-0 pr-2">
                    <p className="font-semibold text-[#1C1917] truncate">
                      {tx.note || tx.categoryName}
                    </p>
                    <p className="text-[10px] text-[#78716C] font-mono">
                      {formatDisplayDate(tx.date)} • {tx.paidBy} quẹt
                    </p>
                  </div>
                  <span className="font-mono font-bold text-[#1C1917] shrink-0 tabular-nums">
                    {formatVND(tx.amount)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </BottomSheet>
  );
};
