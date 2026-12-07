import React, { useState, useEffect, useMemo, useRef } from 'react';
import { X, Check, Trash2, Calendar, Tag, User, DollarSign, FileText, Target, ChevronDown, Landmark, CreditCard as CardIcon } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useToast } from './Toast';
import { formatVND, getLocalDateString, formatDisplayDate } from '../utils/currency';
import { playActionClick } from '../utils/audio';
import { triggerHaptic } from '../utils/haptics';
import { renderGoalIcon } from '../utils/categoryIcons';
import { BottomSheet } from './BottomSheet';
import { CategoryPicker } from './CategoryPicker';
import type { Transaction, CategoryKey, DebtPaymentType } from '../types';

interface EditTransactionModalProps {
  isOpen: boolean;
  onClose: () => void;
  transaction: Transaction | null;
  zIndex?: string;
}

export const EditTransactionModal: React.FC<EditTransactionModalProps> = ({
  isOpen,
  onClose,
  transaction,
  zIndex = 'z-70'
}) => {
  const { categories, editTransaction, removeTransaction, financialGoals, activeCreditCards, creditCards } = useApp();
  const { showToast } = useToast();

  const [txType, setTxType] = useState<'EXPENSE' | 'INCOME'>('EXPENSE');
  const [amountStr, setAmountStr] = useState<string>('0');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('');
  const [paidBy, setPaidBy] = useState<'Chồng' | 'Vợ'>('Chồng');
  const [date, setDate] = useState<string>('');
  const [note, setNote] = useState<string>('');
  const [selectedGoalId, setSelectedGoalId] = useState<string | null>(transaction?.goalId || null);
  const [debtPaymentType, setDebtPaymentType] = useState<DebtPaymentType>(transaction?.debtPaymentType || 'PRINCIPAL');
  const [selectedCardId, setSelectedCardId] = useState<string | null>(transaction?.cardId || null);
  const [applyToCardBalance, setApplyToCardBalance] = useState<boolean>(transaction?.applyToCardBalance !== false);
  const [isSettled, setIsSettled] = useState<boolean>(false);
  const [settledAt, setSettledAt] = useState<string>('');
  const [settledBy, setSettledBy] = useState<'Chồng' | 'Vợ'>('Chồng');
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  // Lưu vết danh mục và mục tiêu riêng biệt cho Khoản chi vs Thu nhập để không bị mất khi chuyển tab
  const lastExpenseCatId = useRef<string>('');
  const lastIncomeCatId = useRef<string>('');
  const lastExpenseGoalId = useRef<string | null>(null);
  const userUnlinkedGoal = useRef<boolean>(false);

  // Khởi tạo form khi transaction thay đổi
  useEffect(() => {
    if (transaction) {
      const isExpense = (transaction.type || 'EXPENSE') === 'EXPENSE';
      setTxType(transaction.type || 'EXPENSE');
      setAmountStr(String(transaction.amount));
      setSelectedCategoryId(transaction.categoryId);
      setPaidBy(transaction.paidBy as 'Chồng' | 'Vợ');
      setDate(transaction.date || getLocalDateString());
      setNote(transaction.note || '');
      setSelectedGoalId(transaction.goalId || null);
      setDebtPaymentType(transaction.debtPaymentType || 'PRINCIPAL');
      setIsSettled(Boolean(transaction.isSettled));
      setSettledAt(transaction.settledAt || getLocalDateString());
      setSettledBy(transaction.settledBy || (transaction.paidBy as 'Chồng' | 'Vợ') || 'Chồng');
      userUnlinkedGoal.current = !transaction.goalId;

      if (isExpense) {
        lastExpenseCatId.current = transaction.categoryId;
        lastExpenseGoalId.current = transaction.goalId || null;
        setSelectedCardId(transaction.cardId || null);
        setApplyToCardBalance(true);
      } else {
        lastIncomeCatId.current = transaction.categoryId;
        const isCb = Boolean(transaction.isCashback || transaction.categoryId === 'cat_income_cashback');
        setSelectedCardId(isCb ? (transaction.cardId || null) : null);
        setApplyToCardBalance(transaction.applyToCardBalance !== false);
      }
    }
  }, [transaction]);

  // Lọc danh mục theo loại giao dịch
  const currentCategories = useMemo(() => {
    const list = categories.filter((c) => (!c.isArchived || c.id === transaction?.categoryId) && (c.type || 'EXPENSE') === txType);
    return list.length > 0 ? list : categories;
  }, [categories, txType, transaction?.categoryId]);

  // Chuyển đổi loại giao dịch (Khoản chi <-> Thu nhập) và khôi phục đúng danh mục/mục tiêu trước đó
  const handleTypeChange = (newType: 'EXPENSE' | 'INCOME') => {
    if (newType === txType) return;
    playActionClick();
    triggerHaptic(10);
    setTxType(newType);

    if (newType === 'EXPENSE') {
      const expenseList = categories.filter((c) => (!c.isArchived || c.id === transaction?.categoryId) && (c.type || 'EXPENSE') === 'EXPENSE');
      const targetCatId = lastExpenseCatId.current || (transaction?.type === 'EXPENSE' ? transaction.categoryId : '') || expenseList[0]?.id;
      const validCat = expenseList.find((c) => c.id === targetCatId) || expenseList[0];
      if (validCat) {
        setSelectedCategoryId(validCat.id);
      }
      setSelectedGoalId(lastExpenseGoalId.current);
      setSelectedCardId(transaction?.type === 'EXPENSE' ? (transaction.cardId || null) : null);
    } else {
      const incomeList = categories.filter((c) => (!c.isArchived || c.id === transaction?.categoryId) && c.type === 'INCOME');
      const targetCatId = lastIncomeCatId.current || (transaction?.type === 'INCOME' ? transaction.categoryId : '') || incomeList[0]?.id;
      const validCat = incomeList.find((c) => c.id === targetCatId) || incomeList[0];
      if (validCat) {
        setSelectedCategoryId(validCat.id);
      }
      setSelectedGoalId(null);
      const isTargetCashback = validCat?.id === 'cat_income_cashback' || Boolean(transaction?.isCashback);
      setSelectedCardId(isTargetCashback ? (transaction?.cardId || activeCreditCards[0]?.id || null) : null);
    }
  };

  // Chọn danh mục
  const handleSelectCategory = (catId: string) => {
    setSelectedCategoryId(catId);
    userUnlinkedGoal.current = false;

    if (txType === 'EXPENSE') {
      lastExpenseCatId.current = catId;
    } else {
      lastIncomeCatId.current = catId;
      if (catId === 'cat_income_cashback' && !selectedCardId) {
        setSelectedCardId(transaction?.cardId || activeCreditCards[0]?.id || null);
      }
    }
  };

  // Đảm bảo selectedCategoryId luôn hợp lệ với loại giao dịch
  useEffect(() => {
    if (currentCategories.length > 0 && !currentCategories.some((c) => c.id === selectedCategoryId)) {
      const preferredId = txType === 'EXPENSE' ? lastExpenseCatId.current : lastIncomeCatId.current;
      const match = currentCategories.find((c) => c.id === preferredId);
      setSelectedCategoryId(match ? match.id : currentCategories[0].id);
    }
  }, [txType, currentCategories, selectedCategoryId]);

  // Xác định mục tiêu liên quan dựa trên danh mục được chọn (Trả nợ hoặc Tích lũy)
  const matchingGoals = useMemo(() => {
    const currentCat = categories.find((c) => c.id === selectedCategoryId);
    if (!currentCat) return [];

    const isDebtCat = currentCat.id === 'cat_debt' 
      || currentCat.name.toLowerCase().includes('nợ') 
      || currentCat.name.toLowerCase().includes('ngân hàng');

    const isSavingCat = currentCat.categoryKey === 'SAVING' 
      || currentCat.name.toLowerCase().includes('tích lũy') 
      || currentCat.name.toLowerCase().includes('tiết kiệm');

    if (isDebtCat) {
      return financialGoals.filter((g) => (g.status === 'ACTIVE' || g.id === transaction?.goalId) && g.type === 'DEBT_PAYOFF');
    }
    if (isSavingCat) {
      return financialGoals.filter((g) => (g.status === 'ACTIVE' || g.id === transaction?.goalId) && g.type === 'SAVINGS');
    }
    return [];
  }, [categories, selectedCategoryId, financialGoals, transaction?.goalId]);

  // Xác định xem đây có phải là giao dịch trả nợ ngân hàng không (theo danh mục, mục tiêu, hoặc bản thân giao dịch)
  const isDebtExpense = useMemo(() => {
    if (txType !== 'EXPENSE') return false;
    const currentCat = categories.find((c) => c.id === selectedCategoryId);
    const catNameLower = (currentCat?.name || '').toLowerCase();
    const isCatDebt = currentCat?.id === 'cat_debt' || catNameLower.includes('nợ') || catNameLower.includes('ngân hàng');
    const selectedGoal = financialGoals.find((g) => g.id === selectedGoalId);
    const isGoalDebt = selectedGoal?.type === 'DEBT_PAYOFF';
    const hadDebtPaymentType = Boolean(transaction?.debtPaymentType);
    return isCatDebt || isGoalDebt || hadDebtPaymentType;
  }, [txType, categories, selectedCategoryId, financialGoals, selectedGoalId, transaction?.debtPaymentType]);

  // Tự động duy trì và khôi phục mục tiêu tài chính khi danh mục khớp (ví dụ: Trả nợ ngân hàng / Tích lũy)
  useEffect(() => {
    if (matchingGoals.length > 0) {
      if (!userUnlinkedGoal.current) {
        setSelectedGoalId((prev) => {
          if (prev && matchingGoals.some((g) => g.id === prev)) return prev;
          if (lastExpenseGoalId.current && matchingGoals.some((g) => g.id === lastExpenseGoalId.current)) {
            return lastExpenseGoalId.current;
          }
          if (transaction?.goalId && matchingGoals.some((g) => g.id === transaction.goalId)) {
            return transaction.goalId;
          }
          return matchingGoals[0].id;
        });
      }
    } else {
      setSelectedGoalId(null);
    }
  }, [matchingGoals, transaction?.goalId]);

  if (!isOpen || !transaction) return null;

  // Xử lý lưu thay đổi
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(amountStr);
    if (isNaN(amount) || amount <= 0) {
      showToast('Vui lòng nhập số tiền lớn hơn 0', 'warning');
      return;
    }

    if (!date) {
      showToast('Vui lòng chọn ngày giao dịch', 'warning');
      return;
    }

    const cat = categories.find((c) => c.id === selectedCategoryId) || currentCategories[0];
    if (!cat) {
      showToast('Vui lòng chọn danh mục hợp lệ', 'warning');
      return;
    }

    try {
      setIsSaving(true);
      playActionClick();
      triggerHaptic(10);

      const selectedGoal = financialGoals.find((g) => g.id === selectedGoalId);

      const updatedTx: Transaction = {
        ...transaction,
        amount,
        type: txType,
        categoryId: cat.id,
        categoryName: cat.name,
        categoryKey: cat.categoryKey as CategoryKey,
        paidBy,
        note: note.trim() || cat.name,
        date,
      };

      if (selectedGoalId) {
        updatedTx.goalId = selectedGoalId;
        updatedTx.goalName = selectedGoal?.title || '';
      } else {
        delete updatedTx.goalId;
        delete updatedTx.goalName;
      }

      // Lưu phân loại trả gốc hoặc trả lãi nếu là giao dịch trả nợ
      if (isDebtExpense) {
        updatedTx.debtPaymentType = debtPaymentType;
      } else {
        delete updatedTx.debtPaymentType;
      }

      // Xử lý Phương thức thanh toán & Thẻ tín dụng
      if (txType === 'EXPENSE' && selectedCardId) {
        const chosenCard = activeCreditCards.find((c) => c.id === selectedCardId) || creditCards.find((c) => c.id === selectedCardId);
        updatedTx.paymentMethod = 'CREDIT_CARD';
        updatedTx.cardId = chosenCard ? chosenCard.id : selectedCardId;
        updatedTx.cardName = chosenCard ? chosenCard.name : (transaction.cardName || '');
        updatedTx.isSettled = isSettled;
        delete updatedTx.isCashback;
        delete updatedTx.applyToCardBalance;
        if (isSettled) {
          updatedTx.settledAt = settledAt || getLocalDateString();
          updatedTx.settledBy = settledBy;
          if (transaction.settlementBatchId) {
            updatedTx.settlementBatchId = transaction.settlementBatchId;
          }
        } else {
          delete updatedTx.settledAt;
          delete updatedTx.settledBy;
          delete updatedTx.settlementBatchId;
        }
      } else if (txType === 'INCOME' && (transaction.isCashback || cat.id === 'cat_income_cashback')) {
        const fallbackCardId = selectedCardId || transaction.cardId || activeCreditCards[0]?.id || null;
        const chosenCard = fallbackCardId
          ? (activeCreditCards.find((c) => c.id === fallbackCardId) || creditCards.find((c) => c.id === fallbackCardId))
          : null;
        updatedTx.paymentMethod = 'CREDIT_CARD';
        updatedTx.isCashback = true;
        updatedTx.applyToCardBalance = applyToCardBalance;
        updatedTx.cardId = chosenCard ? chosenCard.id : (fallbackCardId || undefined);
        updatedTx.cardName = chosenCard ? chosenCard.name : (transaction.cardName || '');
        if (applyToCardBalance) {
          updatedTx.isSettled = isSettled;
          if (isSettled) {
            updatedTx.settledAt = settledAt || getLocalDateString();
            updatedTx.settledBy = settledBy;
            if (transaction.settlementBatchId) {
              updatedTx.settlementBatchId = transaction.settlementBatchId;
            }
          } else {
            delete updatedTx.settledAt;
            delete updatedTx.settledBy;
            delete updatedTx.settlementBatchId;
          }
        } else {
          delete updatedTx.isSettled;
          delete updatedTx.settledAt;
          delete updatedTx.settledBy;
          delete updatedTx.settlementBatchId;
        }
      } else {
        updatedTx.paymentMethod = 'CASH';
        delete updatedTx.cardId;
        delete updatedTx.cardName;
        delete updatedTx.isSettled;
        delete updatedTx.settledAt;
        delete updatedTx.settledBy;
        delete updatedTx.settlementBatchId;
        delete updatedTx.isCashback;
        delete updatedTx.applyToCardBalance;
      }

      await editTransaction(transaction, updatedTx);
      showToast(`Đã cập nhật ${txType === 'EXPENSE' ? 'khoản chi' : 'thu nhập'} thành công!`, 'success');
      onClose();
    } catch (err) {
      console.error('Lỗi khi cập nhật giao dịch:', err);
      showToast('Có lỗi xảy ra khi lưu thay đổi.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // Xử lý xóa nhanh từ modal
  const handleDelete = async () => {
    const typeLabel = transaction.type === 'INCOME' ? 'khoản thu' : 'khoản chi';
    if (window.confirm(`Bạn có chắc muốn xóa ${typeLabel} "${transaction.note || transaction.categoryName}" (${formatVND(transaction.amount)})?`)) {
      try {
        setIsDeleting(true);
        playActionClick();
        triggerHaptic(15);
        await removeTransaction(transaction);
        showToast(`Đã xóa ${typeLabel}`, 'info');
        onClose();
      } catch (err) {
        console.error('Lỗi khi xóa giao dịch:', err);
        showToast('Có lỗi xảy ra khi xóa.', 'error');
      } finally {
        setIsDeleting(false);
      }
    }
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      zIndex={zIndex}
      title={`Chỉnh sửa ${txType === 'EXPENSE' ? 'khoản chi' : 'thu nhập'}`}
      subtitle={transaction.note || transaction.categoryName}
      maxHeight="max-h-[92dvh] sm:max-h-[88vh]"
    >
      <form onSubmit={handleSave} className="space-y-4">
        {/* Bộ chọn loại giao dịch: Khoản chi vs Thu nhập */}
          <div className="grid grid-cols-2 gap-1 p-1 bg-[#F5F3EF] border border-[#E6E2DA] rounded-2xl shadow-2xs">
            <button
              type="button"
              onClick={() => handleTypeChange('EXPENSE')}
              className={`py-2 rounded-xl text-xs font-semibold transition-all tactile-btn cursor-pointer ${
                txType === 'EXPENSE'
                  ? 'bg-white text-[#C15C3D] shadow-xs'
                  : 'text-[#78716C] hover:text-[#1C1917]'
              }`}
            >
              Khoản chi
            </button>
            <button
              type="button"
              onClick={() => handleTypeChange('INCOME')}
              className={`py-2 rounded-xl text-xs font-semibold transition-all tactile-btn cursor-pointer ${
                txType === 'INCOME'
                  ? 'bg-[#0F3D39] text-white shadow-xs'
                  : 'text-[#78716C] hover:text-[#1C1917]'
              }`}
            >
              Thu nhập
            </button>
          </div>

          {/* Số tiền & Ngày ghi nhận (2 cột trên desktop) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-[#78716C] mb-1.5">
                Số tiền (VNĐ)
              </label>
              <div className="relative">
                <input
                  type="number"
                  min="1"
                  step="any"
                  value={amountStr}
                  onChange={(e) => setAmountStr(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6E2DA] bg-[#FAF9F6] font-mono text-lg font-bold text-[#1C1917] focus:outline-none focus:ring-2 focus:ring-[#0F3D39]/20 focus:border-[#0F3D39]"
                  placeholder="Nhập số tiền..."
                  required
                />
                <div className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-mono font-medium text-[#78716C]">
                  {formatVND(Number(amountStr) || 0)}
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#78716C] mb-1.5">
                Ngày ghi nhận
              </label>
              <div className="relative w-full min-w-0 flex items-center justify-between px-3.5 py-3 rounded-xl border border-[#E6E2DA] bg-[#FAF9F6] text-xs font-mono text-[#1C1917] shadow-2xs hover:border-[#0F3D39] transition-colors">
                <div className="flex items-center gap-2 min-w-0">
                  <Calendar className="w-4 h-4 text-[#0F3D39] shrink-0" />
                  <span className="font-bold text-[#1C1917] tabular-nums tracking-tight">
                    {formatDisplayDate(date)}
                  </span>
                </div>
                <span className="text-[10px] text-[#A8A29E] font-sans shrink-0">
                  Đổi ngày ▾
                </span>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                  required
                />
              </div>
            </div>
          </div>

          {/* Ghi chú thêm (ngay sau Số tiền) */}
          <div>
            <label className="block text-xs font-medium text-[#78716C] mb-1.5">
              Ghi chú thêm
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="VD: Cà phê sáng, Đi siêu thị..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6E2DA] bg-[#FAF9F6] text-xs text-[#1C1917] placeholder:text-[#A8A29E] focus:outline-none focus:ring-2 focus:ring-[#0F3D39]/20 focus:border-[#0F3D39]"
            />
          </div>

          {/* Chọn danh mục nhanh 1-chạm kèm nút chú thích (i) */}
          <CategoryPicker
            categories={currentCategories}
            selectedCategoryId={selectedCategoryId}
            onSelect={handleSelectCategory}
            label={txType === 'EXPENSE' ? 'Danh mục chi tiêu' : 'Danh mục thu nhập'}
            accentType={txType}
          />

          {/* Phân loại khoản trả nợ ngân hàng: Trả nợ gốc vs Trả tiền lãi (Luôn hiển thị khi là khoản nợ) */}
          {isDebtExpense && (
            <div className="bg-[#FAF9F6] border border-[#E6E2DA] rounded-2xl p-2.5 flex flex-col gap-1.5 shadow-2xs animate-in fade-in duration-150">
              <div className="flex items-center justify-between px-0.5">
                <span className="text-xs font-semibold text-[#B45309] flex items-center gap-1.5">
                  <Landmark className="w-3.5 h-3.5 text-[#B45309]" />
                  Phân loại trả nợ:
                </span>
                <span className="text-[10.5px] text-[#78716C] font-mono">
                  {debtPaymentType === 'PRINCIPAL' ? 'Trừ dư nợ gốc' : 'Chỉ tính lãi (giữ gốc)'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 bg-[#F5F3EF] p-1 rounded-xl border border-[#E6E2DA]">
                <button
                  type="button"
                  onClick={() => {
                    playActionClick();
                    triggerHaptic(8);
                    setDebtPaymentType('PRINCIPAL');
                  }}
                  className={`py-2 px-2 rounded-lg text-xs font-semibold transition-all tactile-btn flex items-center justify-center gap-1.5 cursor-pointer ${
                    debtPaymentType === 'PRINCIPAL'
                      ? 'bg-[#0F3D39] text-white shadow-2xs font-bold'
                      : 'text-[#78716C] hover:text-[#1C1917]'
                  }`}
                >
                  <span>Trả nợ gốc</span>
                  <span className={`text-[10px] font-mono ${debtPaymentType === 'PRINCIPAL' ? 'text-white/80' : 'text-[#A8A29E]'}`}>
                    (-Dư nợ)
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playActionClick();
                    triggerHaptic(8);
                    setDebtPaymentType('INTEREST');
                  }}
                  className={`py-2 px-2 rounded-lg text-xs font-semibold transition-all tactile-btn flex items-center justify-center gap-1.5 cursor-pointer ${
                    debtPaymentType === 'INTEREST'
                      ? 'bg-[#B45309] text-white shadow-2xs font-bold'
                      : 'text-[#78716C] hover:text-[#1C1917]'
                  }`}
                >
                  <span>Trả tiền lãi</span>
                  <span className={`text-[10px] font-mono ${debtPaymentType === 'INTEREST' ? 'text-white/80' : 'text-[#A8A29E]'}`}>
                    (Giữ gốc)
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Dải chọn Mục tiêu Tự do Tài chính liên kết */}
          {matchingGoals.length > 0 && (
            <div className="bg-[#FAF9F6] border border-[#E6E2DA] rounded-2xl p-2.5 flex flex-col gap-1.5 shadow-2xs animate-in fade-in duration-150">
              <div className="flex items-center justify-between px-0.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0F3D39]">
                  <Target className="w-3.5 h-3.5 text-[#B45309]" />
                  <span>Gắn vào mục tiêu Tự do Tài chính:</span>
                </div>
                {selectedGoalId && (
                  <button
                    type="button"
                    onClick={() => {
                      playActionClick();
                      triggerHaptic(10);
                      setSelectedGoalId(null);
                      if (txType === 'EXPENSE') {
                        lastExpenseGoalId.current = null;
                      }
                      userUnlinkedGoal.current = true;
                    }}
                    className="text-[10px] text-[#78716C] hover:text-[#E11D48] underline transition-colors cursor-pointer"
                  >
                    Không gắn
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                {matchingGoals.map((g) => {
                  const isChosen = selectedGoalId === g.id;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => {
                        playActionClick();
                        triggerHaptic(10);
                        const nextGoalId = isChosen ? null : g.id;
                        setSelectedGoalId(nextGoalId);
                        if (txType === 'EXPENSE') {
                          lastExpenseGoalId.current = nextGoalId;
                        }
                        userUnlinkedGoal.current = !nextGoalId;
                      }}
                      className={`shrink-0 px-2.5 py-1.5 rounded-xl text-xs font-medium border flex items-center gap-1.5 transition-all tactile-btn cursor-pointer ${
                        isChosen
                          ? 'bg-[#0F3D39] text-white border-[#0F3D39] shadow-2xs font-semibold'
                          : 'bg-white text-[#1C1917] border-[#E6E2DA] hover:bg-[#F5F3EF]'
                      }`}
                    >
                      <span className="shrink-0 flex items-center justify-center">
                        {renderGoalIcon(
                          g.icon,
                          g.type,
                          "w-3.5 h-3.5",
                          isChosen ? 'currentColor' : (g.color || (g.type === 'DEBT_PAYOFF' ? '#B45309' : '#10B981'))
                        )}
                      </span>
                      <span className="truncate max-w-[130px]">{g.title}</span>
                      <span className={`text-[10px] font-mono ${isChosen ? 'text-white/80' : 'text-[#78716C]'}`}>
                        ({formatVND(g.currentAmount, false)}₫)
                      </span>
                      {isChosen && <Check className="w-3 h-3 stroke-[2.5]" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Chọn người chi / người nhận */}
          <div>
            <label className="block text-xs font-medium text-[#78716C] mb-1.5">
              {txType === 'EXPENSE' ? 'Người chi tiền' : 'Người nhận tiền'}
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(['Chồng', 'Vợ'] as const).map((person) => {
                const isSelected = paidBy === person;
                return (
                  <button
                    key={person}
                    type="button"
                    onClick={() => {
                      playActionClick();
                      triggerHaptic(10);
                      setPaidBy(person);
                    }}
                    className={`py-2 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                      isSelected
                        ? person === 'Chồng'
                          ? 'border-[#0F3D39] bg-[#E7EFEF] text-[#0F3D39]'
                          : 'border-[#B45309] bg-[#FEF3C7] text-[#B45309]'
                        : 'border-[#E6E2DA] bg-white text-[#78716C] hover:bg-[#FAF9F6]'
                    }`}
                  >
                    <User className="w-3.5 h-3.5" />
                    <span>{person}</span>
                    {isSelected && <Check className="w-3 h-3 ml-1" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Phương thức thanh toán & Thẻ tín dụng (Chỉ hiển thị khi là Khoản chi & Có thẻ hoặc giao dịch đang là quẹt thẻ) */}
          {txType === 'EXPENSE' && (activeCreditCards.length > 0 || Boolean(transaction?.cardId)) && (
            <div className="bg-[#FAF9F6] border border-[#E6E2DA] rounded-2xl p-2.5 space-y-2 shadow-2xs">
              <div className="flex items-center justify-between px-0.5">
                <span className="text-[11px] font-semibold text-[#78716C] uppercase tracking-wider flex items-center gap-1.5">
                  <CardIcon className="w-3.5 h-3.5 text-[#0F3D39]" />
                  Hình thức thanh toán
                </span>
                {transaction?.isSettled && (
                  <span className="text-[10px] font-medium bg-[#ECFDF5] text-[#059669] border border-[#A7F3D0] px-1.5 py-0.2 rounded-md">
                    Đã tất toán sao kê
                  </span>
                )}
              </div>

              {/* Toggle 2 tab: Tiền mặt / CK vs Thẻ tín dụng */}
              <div className="grid grid-cols-2 gap-1 p-1 bg-white border border-[#E6E2DA] rounded-xl shadow-2xs">
                <button
                  type="button"
                  onClick={() => {
                    playActionClick();
                    triggerHaptic(6);
                    setSelectedCardId(null);
                  }}
                  className={`py-1.5 px-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    !selectedCardId
                      ? 'bg-[#0F3D39] text-white shadow-2xs'
                      : 'text-[#78716C] hover:text-[#1C1917]'
                  }`}
                >
                  Tiền mặt / CK
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playActionClick();
                    triggerHaptic(6);
                    if (!selectedCardId) {
                      const defaultCard = transaction?.cardId || activeCreditCards[0]?.id || null;
                      setSelectedCardId(defaultCard);
                    }
                  }}
                  className={`py-1.5 px-2 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center justify-center gap-1 ${
                    selectedCardId
                      ? 'bg-[#0F3D39] text-white shadow-2xs'
                      : 'text-[#78716C] hover:text-[#1C1917]'
                  }`}
                >
                  <CardIcon className="w-3.5 h-3.5" />
                  <span>Thẻ tín dụng</span>
                </button>
              </div>

              {/* Danh sách thẻ tín dụng để lựa chọn (khi chọn tab Thẻ tín dụng) */}
              {selectedCardId && (
                <div className="pt-1 space-y-1.5 animate-in fade-in duration-150">
                  <label className="block text-[10px] font-semibold text-[#78716C] uppercase tracking-wider">
                    Chọn thẻ quẹt:
                  </label>
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                    {activeCreditCards.map((card) => {
                      const isChosen = selectedCardId === card.id;
                      return (
                        <button
                          key={card.id}
                          type="button"
                          onClick={() => {
                            playActionClick();
                            triggerHaptic(8);
                            setSelectedCardId(card.id);
                          }}
                          className={`shrink-0 px-2.5 py-1.5 rounded-xl text-xs font-medium border flex items-center gap-2 transition-all cursor-pointer ${
                            isChosen
                              ? 'bg-white border-[#0F3D39] ring-2 ring-[#0F3D39]/20 shadow-xs'
                              : 'bg-white text-[#1C1917] border-[#E6E2DA] hover:bg-[#F5F3EF]'
                          }`}
                        >
                          <div
                            className="w-4 h-4 rounded-md flex items-center justify-center text-white shrink-0 shadow-2xs"
                            style={{ backgroundColor: card.color || '#0F3D39' }}
                          >
                            <CardIcon className="w-2.5 h-2.5" />
                          </div>
                          <span className="font-semibold truncate max-w-[120px]">{card.name}</span>
                          <span className="font-mono text-[10px] text-[#78716C]">•••• {card.last4Digits}</span>
                          {isChosen && <Check className="w-3 h-3 text-[#0F3D39] stroke-[2.5]" />}
                        </button>
                      );
                    })}
                  </div>

                  {/* Khối quản lý trạng thái quyết toán thẻ & Ngày quyết toán */}
                  <div className="mt-2 bg-white border border-[#E6E2DA] rounded-xl p-3 space-y-2.5 shadow-2xs">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-[#78716C] uppercase tracking-wider flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-[#0F3D39]" />
                        Trạng thái quyết toán
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                          isSettled
                            ? 'bg-[#ECFDF5] text-[#059669] border-[#A7F3D0]'
                            : 'bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]'
                        }`}
                      >
                        {isSettled ? 'Đã tất toán sao kê' : 'Chờ sao kê'}
                      </span>
                    </div>

                    {isSettled ? (
                      <div className="space-y-2 pt-1 border-t border-[#F5F3EF]">
                        <div className="grid grid-cols-2 gap-2">
                          {/* Thuộc tính Ngày quyết toán */}
                          <div>
                            <label className="block text-[10px] font-semibold text-[#78716C] mb-1 uppercase tracking-wider">
                              Ngày quyết toán
                            </label>
                            <div className="relative flex items-center justify-between px-2.5 py-1.5 rounded-lg border border-[#E6E2DA] bg-[#FAF9F6] text-xs font-mono text-[#1C1917] shadow-2xs hover:border-[#0F3D39] transition-colors">
                              <span className="font-bold tabular-nums">
                                {formatDisplayDate(settledAt)}
                              </span>
                              <span className="text-[10px] text-[#A8A29E] font-sans">Đổi ▾</span>
                              <input
                                type="date"
                                value={settledAt}
                                onChange={(e) => setSettledAt(e.target.value)}
                                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                              />
                            </div>
                          </div>

                          {/* Người quyết toán */}
                          <div>
                            <label className="block text-[10px] font-semibold text-[#78716C] mb-1 uppercase tracking-wider">
                              Người quyết toán
                            </label>
                            <div className="flex bg-[#F5F3EF] border border-[#E6E2DA] rounded-lg p-0.5 shadow-2xs">
                              <button
                                type="button"
                                onClick={() => setSettledBy('Chồng')}
                                className={`flex-1 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer ${
                                  settledBy === 'Chồng'
                                    ? 'bg-[#0F3D39] text-white shadow-2xs'
                                    : 'text-[#78716C]'
                                }`}
                              >
                                Chồng
                              </button>
                              <button
                                type="button"
                                onClick={() => setSettledBy('Vợ')}
                                className={`flex-1 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer ${
                                  settledBy === 'Vợ'
                                    ? 'bg-[#B45309] text-white shadow-2xs'
                                    : 'text-[#78716C]'
                                }`}
                              >
                                Vợ
                              </button>
                            </div>
                          </div>
                        </div>

                        {/* Nút hủy quyết toán về chờ sao kê */}
                        <div className="pt-1 flex justify-end">
                          <button
                            type="button"
                            onClick={() => {
                              playActionClick();
                              triggerHaptic(8);
                              setIsSettled(false);
                            }}
                            className="text-[11px] text-[#DC2626] hover:text-[#991B1B] font-medium hover:underline flex items-center gap-1 cursor-pointer"
                          >
                            ↩ Chuyển về chờ sao kê
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="pt-1 flex items-center justify-between border-t border-[#F5F3EF]">
                        <span className="text-[10px] text-[#78716C]">
                          Khoản này đang nằm trong danh sách chờ quyết toán thẻ.
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            playActionClick();
                            triggerHaptic(8);
                            setIsSettled(true);
                            if (!settledAt) setSettledAt(getLocalDateString());
                          }}
                          className="text-[11px] text-[#059669] hover:text-[#047857] font-semibold hover:underline cursor-pointer shrink-0"
                        >
                          ✓ Đánh dấu đã trả
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Cấu hình Hoàn tiền thẻ tín dụng (Cashback) khi là Thu nhập hoàn tiền */}
          {txType === 'INCOME' && (transaction.isCashback || selectedCategoryId === 'cat_income_cashback') && (activeCreditCards.length > 0 || Boolean(transaction?.cardId)) && (
            <div className="bg-[#ECFDF5]/60 border border-[#A7F3D0] rounded-2xl p-3 space-y-2.5 shadow-2xs">
              <div className="flex items-center justify-between px-0.5">
                <span className="text-[11px] font-bold text-[#065F46] uppercase tracking-wider flex items-center gap-1.5">
                  <CardIcon className="w-3.5 h-3.5 text-[#059669]" />
                  Thẻ nhận hoàn tiền (Cashback)
                </span>
                {isSettled && applyToCardBalance && (
                  <span className="text-[10px] font-semibold bg-white text-[#059669] border border-[#A7F3D0] px-1.5 py-0.2 rounded-md">
                    Đã quyết toán cùng sao kê
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                {activeCreditCards.map((card) => {
                  const isChosen = (selectedCardId || transaction.cardId) === card.id;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => {
                        playActionClick();
                        triggerHaptic(8);
                        setSelectedCardId(card.id);
                      }}
                      className={`shrink-0 px-2.5 py-1.5 rounded-xl text-xs font-medium border flex items-center gap-2 transition-all cursor-pointer ${
                        isChosen
                          ? 'bg-white border-[#059669] ring-2 ring-[#059669]/20 shadow-xs'
                          : 'bg-white text-[#1C1917] border-[#E6E2DA] hover:bg-[#F5F3EF]'
                      }`}
                    >
                      <div
                        className="w-4 h-4 rounded-md flex items-center justify-center text-white shrink-0 shadow-2xs"
                        style={{ backgroundColor: card.color || '#0F3D39' }}
                      >
                        <CardIcon className="w-2.5 h-2.5" />
                      </div>
                      <span className="font-semibold truncate max-w-[120px]">{card.name}</span>
                      <span className="font-mono text-[10px] text-[#78716C]">•••• {card.last4Digits}</span>
                      {isChosen && <Check className="w-3 h-3 text-[#059669] stroke-[2.5]" />}
                    </button>
                  );
                })}
              </div>

              <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-[#A7F3D0] bg-white text-xs cursor-pointer select-none">
                <span className="text-[#065F46] font-medium">
                  Cấn trừ trực tiếp vào dư nợ thẻ tín dụng (đúng kỳ)
                </span>
                <input
                  type="checkbox"
                  checked={applyToCardBalance}
                  onChange={(e) => setApplyToCardBalance(e.target.checked)}
                  className="w-4 h-4 accent-[#059669] cursor-pointer"
                />
              </label>

              {applyToCardBalance && (
                <div className="flex items-center justify-between text-[11px] bg-white border border-[#E6E2DA] rounded-xl px-3 py-2">
                  <span className="text-[#78716C]">
                    {isSettled ? 'Đã khấu trừ vào đợt quyết toán' : 'Đang cấn trừ vào đúng kỳ sao kê tương ứng'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      playActionClick();
                      setIsSettled((prev) => !prev);
                      if (!settledAt) setSettledAt(getLocalDateString());
                    }}
                    className={`font-semibold hover:underline cursor-pointer ${
                      isSettled ? 'text-[#DC2626]' : 'text-[#059669]'
                    }`}
                  >
                    {isSettled ? '↩ Mở lại để cấn trừ' : '✓ Đánh dấu đã quyết toán'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Nút hành động */}
          <div className="pt-3 border-t border-[#F5F3EF] flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleDelete}
              disabled={isDeleting || isSaving}
              className="px-3.5 py-2.5 rounded-xl text-xs font-semibold text-[#E11D48] bg-white border border-[#FECDD3] hover:bg-[#FFF1F2] hover:border-[#FDA4AF] shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{isDeleting ? 'Đang xóa...' : 'Xóa khoản này'}</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  playActionClick();
                  onClose();
                }}
                disabled={isSaving || isDeleting}
                className="px-3.5 py-2.5 rounded-xl border border-[#E6E2DA] text-xs font-semibold text-[#78716C] hover:bg-[#F5F3EF] transition-all cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={isSaving || isDeleting}
                className="px-4 py-2.5 rounded-xl bg-[#0F3D39] text-white text-xs font-semibold hover:bg-[#134E48] shadow-sm transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{isSaving ? 'Đang lưu...' : 'Lưu thay đổi'}</span>
              </button>
            </div>
          </div>
        </form>
    </BottomSheet>
  );
};
