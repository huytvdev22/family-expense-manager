import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Sparkles,
  Copy,
  Check,
  ClipboardPaste,
  Trash2,
  Calendar,
  Tag,
  User,
  ArrowRight,
  ArrowLeft,
  AlertCircle,
  FileCode,
  CheckCircle2,
  Loader2,
  Info,
  Target,
  Landmark,
  CreditCard as CreditCardIcon,
  ExternalLink,
  AlertTriangle,
  RotateCcw
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatVND, getLocalDateString } from '../utils/currency';
import { playActionClick, playSuccessChime } from '../utils/audio';
import { triggerHaptic } from '../utils/haptics';
import { renderCategoryIcon } from '../utils/categoryIcons';
import { BottomSheet } from './BottomSheet';
import { useToast } from './Toast';
import {
  AIPromptPurpose,
  AI_PROMPT_PURPOSES,
  generateAIPrompt
} from '../utils/aiPrompts';
import {
  ParsedTransactionItem,
  ParsedPendingItem,
  parseAITransactionsJson,
  parseAIPendingExpensesJson
} from '../utils/jsonTransactionParser';
import {
  clearAIBatchDraft,
  hasMeaningfulAIBatchDraft,
  loadAIBatchDraft,
  saveAIBatchDraft
} from '../utils/aiDraftStorage';
import type { Category, DebtPaymentType, Transaction } from '../types';

type DeletedTxRecord = { item: ParsedTransactionItem; index: number };
type DeletedPendingRecord = { item: ParsedPendingItem; index: number };

interface AIBatchImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialPurpose?: AIPromptPurpose;
}

export const AIBatchImportModal: React.FC<AIBatchImportModalProps> = ({
  isOpen,
  onClose,
  initialPurpose = 'EXPENSE'
}) => {
  const {
    categories,
    userRole,
    activeHousehold,
    financialGoals,
    activeCreditCards,
    creditCards,
    unsettledCardExpenses,
    settleCard,
    logBatchTransactions,
    logBatchPendingExpenses,
    firebaseUser
  } = useApp();
  const { showToast } = useToast();

  // Tab chính: 'PROMPT' (Lấy prompt) | 'IMPORT' (Dán & Phê duyệt)
  const [activeTab, setActiveTab] = useState<'PROMPT' | 'IMPORT'>('PROMPT');

  // Mục đích trích xuất: 'EXPENSE' | 'CREDIT_CARD' | 'INCOME' | 'PENDING' | 'DEBT_PAYMENT' | 'ALL'
  const [selectedPurpose, setSelectedPurpose] = useState<AIPromptPurpose>(initialPurpose);

  // Thẻ tín dụng mặc định (khi dùng chế độ sao kê thẻ hoặc gán nhanh cho lô chi tiêu)
  const [selectedDefaultCardId, setSelectedDefaultCardId] = useState<string | null>(null);

  // Trạng thái đã sao chép Prompt
  const [copiedPrompt, setCopiedPrompt] = useState<boolean>(false);

  // Dữ liệu nhập vào
  const [rawJsonInput, setRawJsonInput] = useState<string>('');
  const [parseError, setParseError] = useState<string | null>(null);

  // Danh sách giao dịch sau khi parse
  const [isReviewMode, setIsReviewMode] = useState<boolean>(false);
  const [parsedTransactions, setParsedTransactions] = useState<ParsedTransactionItem[]>([]);
  const [parsedPendingItems, setParsedPendingItems] = useState<ParsedPendingItem[]>([]);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [isRestoredDraft, setIsRestoredDraft] = useState<boolean>(false);
  const [deletedTxStack, setDeletedTxStack] = useState<DeletedTxRecord[]>([]);
  const [deletedPendingStack, setDeletedPendingStack] = useState<DeletedPendingRecord[]>([]);
  const [recentlyRestoredId, setRecentlyRestoredId] = useState<string | null>(null);
  const isDraftHydratedRef = useRef<boolean>(false);
  const restoreHighlightTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (restoreHighlightTimerRef.current !== null) {
        window.clearTimeout(restoreHighlightTimerRef.current);
      }
    };
  }, []);

  // Lấy danh sách tên thành viên trong tổ ấm
  const memberNames = useMemo(() => {
    if (activeHousehold?.memberNames) {
      const names = Object.values(activeHousehold.memberNames).filter(Boolean);
      if (names.length > 0) return names;
    }
    return ['Chồng', 'Vợ'];
  }, [activeHousehold]);

  // Ánh xạ tên hiển thị của thành viên sang vai trò chuẩn ('Chồng' | 'Vợ')
  const memberRoleMap = useMemo<Record<string, 'Chồng' | 'Vợ'>>(() => {
    const map: Record<string, 'Chồng' | 'Vợ'> = {};
    if (!activeHousehold?.memberNames) return map;

    const entries = Object.entries(activeHousehold.memberNames).filter(([, name]) => Boolean(name?.trim()));
    entries.forEach(([uid, name]) => {
      const explicitRole = activeHousehold.memberRoles?.[uid];
      if (explicitRole === 'Chồng' || explicitRole === 'Vợ') {
        map[name] = explicitRole;
        return;
      }
      if (firebaseUser?.uid && uid === firebaseUser.uid) {
        map[name] = userRole;
        return;
      }
      if (entries.length === 2 && firebaseUser?.uid && uid !== firebaseUser.uid) {
        map[name] = userRole === 'Chồng' ? 'Vợ' : 'Chồng';
      }
    });

    return map;
  }, [activeHousehold, firebaseUser?.uid, userRole]);

  // Danh sách các khoản nợ của tổ ấm
  const debtGoals = useMemo(() => {
    return (financialGoals || []).filter((g) => g.type === 'DEBT_PAYOFF');
  }, [financialGoals]);

  // Sinh Prompt động theo mục đích, danh mục và thẻ tín dụng hiện tại của gia đình
  const currentPrompt = useMemo(() => {
    return generateAIPrompt({
      purpose: selectedPurpose,
      categories,
      debtGoals,
      creditCards: activeCreditCards,
      defaultCardId: selectedDefaultCardId,
      memberNames,
      currentRole: userRole
    });
  }, [selectedPurpose, categories, debtGoals, activeCreditCards, selectedDefaultCardId, memberNames, userRole]);

  const resetModalStateToDefault = () => {
    setActiveTab('PROMPT');
    setSelectedPurpose(initialPurpose);
    setSelectedDefaultCardId(
      initialPurpose === 'CREDIT_CARD' ? activeCreditCards[0]?.id || null : null
    );
    setRawJsonInput('');
    setParseError(null);
    setIsReviewMode(false);
    setParsedTransactions([]);
    setParsedPendingItems([]);
    setIsSubmitting(false);
    setCopiedPrompt(false);
    setIsRestoredDraft(false);
    setDeletedTxStack([]);
    setDeletedPendingStack([]);
    setRecentlyRestoredId(null);
  };

  // Khôi phục bản nháp (nếu có) hoặc reset form khi mở modal
  useEffect(() => {
    if (!isOpen) {
      isDraftHydratedRef.current = false;
      return;
    }

    const savedDraft = loadAIBatchDraft(activeHousehold?.id);
    if (savedDraft) {
      setActiveTab(savedDraft.activeTab);
      setSelectedPurpose(savedDraft.selectedPurpose);
      setSelectedDefaultCardId(savedDraft.selectedDefaultCardId);
      setRawJsonInput(savedDraft.rawJsonInput);
      setIsReviewMode(savedDraft.isReviewMode);
      setParsedTransactions(savedDraft.parsedTransactions);
      setParsedPendingItems(savedDraft.parsedPendingItems);
      setParseError(null);
      setIsSubmitting(false);
      setCopiedPrompt(false);
      setIsRestoredDraft(true);
      setDeletedTxStack([]);
      setDeletedPendingStack([]);
      setRecentlyRestoredId(null);
    } else {
      resetModalStateToDefault();
    }

    isDraftHydratedRef.current = true;
  }, [isOpen, initialPurpose, activeHousehold?.id]);

  // Tự động lưu nháp khi dữ liệu thay đổi để không bị mất khi chuyển app ngân hàng
  useEffect(() => {
    if (!isOpen || !isDraftHydratedRef.current) return;
    saveAIBatchDraft(activeHousehold?.id, {
      activeTab,
      selectedPurpose,
      selectedDefaultCardId,
      rawJsonInput,
      isReviewMode,
      parsedTransactions,
      parsedPendingItems
    });
  }, [
    isOpen,
    activeHousehold?.id,
    activeTab,
    selectedPurpose,
    selectedDefaultCardId,
    rawJsonInput,
    isReviewMode,
    parsedTransactions,
    parsedPendingItems
  ]);

  const hasDraftContent = useMemo(
    () =>
      hasMeaningfulAIBatchDraft({
        rawJsonInput,
        parsedTransactions,
        parsedPendingItems
      }),
    [rawJsonInput, parsedTransactions, parsedPendingItems]
  );

  const handleClearDraft = () => {
    playActionClick();
    triggerHaptic(8);
    clearAIBatchDraft(activeHousehold?.id);
    resetModalStateToDefault();
    showToast('Đã xóa bản nháp nhập nhanh AI.', 'info');
  };

  // Helper copy đồng bộ + fallback execCommand để hoạt động ổn định cả khi mở link trên iOS/Android
  const copyTextSafely = async (text: string): Promise<boolean> => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Thử fallback bên dưới
    }
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      textarea.setSelectionRange(0, text.length);
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return ok;
    } catch {
      return false;
    }
  };

  // Sao chép Prompt vào clipboard
  const handleCopyPrompt = async () => {
    playActionClick();
    triggerHaptic(12);
    const copied = await copyTextSafely(currentPrompt);
    if (copied) {
      setCopiedPrompt(true);
      showToast('Đã sao chép câu lệnh gửi AI vào bộ nhớ tạm!', 'success');
      setTimeout(() => setCopiedPrompt(false), 3000);
    } else {
      showToast('Không thể sao chép tự động. Hãy bôi đen và copy thủ công nhé!', 'warning');
    }
  };

  // Copy đồng thời để thẻ <a> mở Gemini hoạt động mượt theo Universal Link / App Link trên iOS & Android
  const handleCopyAndOpenGemini = () => {
    playActionClick();
    triggerHaptic(12);
    void copyTextSafely(currentPrompt).then((copied) => {
      if (copied) {
        setCopiedPrompt(true);
        showToast('Đã copy câu lệnh! Hãy bấm Dán (Paste) và gửi ảnh trong Gemini.', 'success');
        setTimeout(() => setCopiedPrompt(false), 3000);
      } else {
        showToast('Đang mở Gemini — nếu chưa tự copy, hãy quay lại sao chép câu lệnh nhé!', 'warning');
      }
    });
  };

  // Dán từ Clipboard vào ô textarea
  const handlePasteFromClipboard = async () => {
    playActionClick();
    triggerHaptic(10);
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setRawJsonInput(text);
        setParseError(null);
        showToast('Đã dán dữ liệu từ bộ nhớ tạm!', 'info');
      } else {
        showToast('Bộ nhớ tạm đang trống!', 'warning');
      }
    } catch {
      showToast('Trình duyệt chưa cấp quyền đọc bộ nhớ tạm. Bạn hãy dán bằng phím tắt (Ctrl+V hoặc chạm giữ Dán) nhé!', 'info');
    }
  };

  // Nạp dữ liệu mẫu để người dùng thử nghiệm nhanh
  const handleLoadSampleData = () => {
    playActionClick();
    triggerHaptic(10);
    const sampleYear = new Date().getFullYear();
    if (selectedPurpose === 'PENDING') {
      const sample = `\`\`\`json
[
  {
    "title": "Tiền điện sinh hoạt tháng này",
    "amount": 780000,
    "dueDate": "${sampleYear}-11-15",
    "category": "Điện nước",
    "note": "Mã KH: PE02000123456",
    "assignedTo": "${userRole}"
  },
  {
    "title": "Học phí mầm non",
    "amount": 3200000,
    "dueDate": "${sampleYear}-11-20",
    "category": "Học phí",
    "note": "Chuyển khoản theo số tài khoản trường",
    "assignedTo": "Vợ"
  }
]
\`\`\``;
      setRawJsonInput(sample);
    } else if (selectedPurpose === 'DEBT_PAYMENT') {
      const debtTitle = debtGoals[0]?.title || 'Vay ngân hàng mua nhà';
      const sample = `\`\`\`json
[
  {
    "date": "${sampleYear}-11-06",
    "amount": 10000000,
    "type": "EXPENSE",
    "category": "Trả nợ ngân hàng",
    "goalName": "${debtTitle}",
    "debtPaymentType": "PRINCIPAL",
    "note": "Trừ nợ gốc định kỳ kỳ 11",
    "paidBy": "${userRole}"
  },
  {
    "date": "${sampleYear}-11-06",
    "amount": 3450000,
    "type": "EXPENSE",
    "category": "Trả nợ ngân hàng",
    "goalName": "${debtTitle}",
    "debtPaymentType": "INTEREST",
    "note": "Trừ tiền lãi vay tháng 11",
    "paidBy": "${userRole}"
  }
]
\`\`\``;
      setRawJsonInput(sample);
    } else if (selectedPurpose === 'CREDIT_CARD') {
      const targetCard =
        (selectedDefaultCardId ? activeCreditCards.find((c) => c.id === selectedDefaultCardId) : undefined) ||
        activeCreditCards[0];
      const cardNameSample = targetCard?.name || 'HSBC';
      const cashbackCatName = categories.find((c) => c.id === 'cat_income_cashback')?.name || 'Hoàn tiền thẻ';
      const sample = `\`\`\`json
[
  {
    "date": "${sampleYear}-11-06",
    "amount": 345000,
    "type": "EXPENSE",
    "category": "Đi chợ",
    "paymentMethod": "CREDIT_CARD",
    "cardName": "${cardNameSample}",
    "isCashback": false,
    "note": "WINMART+ MUA THUC PHAM",
    "paidBy": "${userRole}"
  },
  {
    "date": "${sampleYear}-11-05",
    "amount": 120000,
    "type": "INCOME",
    "category": "${cashbackCatName}",
    "paymentMethod": "CREDIT_CARD",
    "cardName": "${cardNameSample}",
    "isCashback": true,
    "note": "Hoan tien giao dich the tin dung",
    "paidBy": "${userRole}"
  }
]
\`\`\``;
      setRawJsonInput(sample);
    } else if (selectedPurpose === 'INCOME') {
      const sample = `\`\`\`json
[
  {
    "date": "${sampleYear}-11-05",
    "amount": 15000000,
    "type": "INCOME",
    "category": "Lương",
    "note": "Công ty thanh toán lương tháng 10",
    "paidBy": "${userRole}"
  },
  {
    "date": "${sampleYear}-11-06",
    "amount": 2000000,
    "type": "INCOME",
    "category": "Thưởng",
    "note": "Thưởng dự án hoàn thành tốt",
    "paidBy": "${userRole === 'Chồng' ? 'Vợ' : 'Chồng'}"
  }
]
\`\`\``;
      setRawJsonInput(sample);
    } else {
      const sample = `\`\`\`json
[
  {
    "date": "${sampleYear}-11-06",
    "amount": 55000,
    "type": "EXPENSE",
    "category": "Ăn uống",
    "note": "Cà phê sáng cùng đồng nghiệp",
    "paidBy": "${userRole}"
  },
  {
    "date": "${sampleYear}-11-06",
    "amount": 340000,
    "type": "EXPENSE",
    "category": "Đi chợ",
    "note": "Siêu thị WinMart mua thực phẩm",
    "paidBy": "Vợ"
  },
  {
    "date": "${sampleYear}-11-05",
    "amount": 120000,
    "type": "EXPENSE",
    "category": "Di chuyển",
    "note": "Đổ xăng xe máy",
    "paidBy": "Chồng"
  }
]
\`\`\``;
      setRawJsonInput(sample);
    }
    setParseError(null);
    showToast('Đã nạp dữ liệu mẫu thử nghiệm!', 'info');
  };

  // Thực hiện phân tích dữ liệu JSON
  const handleParseData = () => {
    playActionClick();
    triggerHaptic(12);

    if (!rawJsonInput.trim()) {
      setParseError('Vui lòng dán dữ liệu JSON vào ô bên dưới trước khi bấm phân tích.');
      return;
    }

    if (selectedPurpose === 'PENDING') {
      const result = parseAIPendingExpensesJson(rawJsonInput, categories, userRole, memberRoleMap);
      if (!result.success || result.items.length === 0) {
        setParseError(result.error || 'Không trích xuất được khoản chờ nào.');
        return;
      }
      setParsedPendingItems(result.items);
      setDeletedPendingStack([]);
      setRecentlyRestoredId(null);
      setIsReviewMode(true);
      setParseError(null);
      showToast(`Đã nhận diện thành công ${result.items.length} khoản chờ!`, 'success');
    } else {
      const result = parseAITransactionsJson(
        rawJsonInput,
        categories,
        debtGoals,
        userRole,
        creditCards,
        selectedDefaultCardId,
        memberRoleMap
      );
      if (!result.success || result.items.length === 0) {
        setParseError(result.error || 'Không trích xuất được giao dịch nào.');
        return;
      }
      setParsedTransactions(result.items);
      setDeletedTxStack([]);
      setRecentlyRestoredId(null);
      setIsReviewMode(true);
      setParseError(null);
      showToast(`Đã nhận diện thành công ${result.items.length} giao dịch!`, 'success');
    }
  };

  // Toggle chọn tất cả giao dịch
  const isAllTxSelected = parsedTransactions.length > 0 && parsedTransactions.every((tx) => tx.selected);
  const handleToggleSelectAllTx = () => {
    playActionClick();
    triggerHaptic(8);
    const nextState = !isAllTxSelected;
    setParsedTransactions((prev) => prev.map((tx) => ({ ...tx, selected: nextState })));
  };

  // Toggle chọn tất cả khoản chờ
  const isAllPendingSelected = parsedPendingItems.length > 0 && parsedPendingItems.every((item) => item.selected);
  const handleToggleSelectAllPending = () => {
    playActionClick();
    triggerHaptic(8);
    const nextState = !isAllPendingSelected;
    setParsedPendingItems((prev) => prev.map((item) => ({ ...item, selected: nextState })));
  };

  // Cập nhật 1 trường của giao dịch
  const handleUpdateTxField = (id: string, updates: Partial<ParsedTransactionItem>) => {
    setParsedTransactions((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...updates } : item))
    );
  };

  // Cập nhật 1 trường của khoản chờ
  const handleUpdatePendingField = (id: string, updates: Partial<ParsedPendingItem>) => {
    setParsedPendingItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...updates } : item))
    );
  };

  const triggerRestoreHighlight = (id: string) => {
    setRecentlyRestoredId(id);
    if (restoreHighlightTimerRef.current !== null) {
      window.clearTimeout(restoreHighlightTimerRef.current);
    }
    restoreHighlightTimerRef.current = window.setTimeout(() => {
      setRecentlyRestoredId((prev) => (prev === id ? null : prev));
    }, 1400);
  };

  // Xóa 1 giao dịch khỏi danh sách (lưu vào Undo stack trừ khi đã quyết toán thật)
  const handleDeleteTxItem = (id: string, options?: { recordUndo?: boolean }) => {
    playActionClick();
    triggerHaptic(10);
    const targetIndex = parsedTransactions.findIndex((item) => item.id === id);
    if (targetIndex === -1) return;
    const targetItem = parsedTransactions[targetIndex];
    if (options?.recordUndo ?? true) {
      setDeletedTxStack((prev) => [...prev, { item: targetItem, index: targetIndex }]);
    }
    setParsedTransactions((prev) => prev.filter((item) => item.id !== id));
  };

  // Hoàn tác xóa giao dịch gần nhất về đúng vị trí ban đầu
  const handleUndoDeleteTx = () => {
    if (deletedTxStack.length === 0) return;
    playActionClick();
    triggerHaptic(10);
    const lastDeleted = deletedTxStack[deletedTxStack.length - 1];
    setDeletedTxStack((prev) => prev.slice(0, -1));
    setParsedTransactions((prev) => {
      if (prev.some((tx) => tx.id === lastDeleted.item.id)) return prev;
      const insertAt = Math.min(lastDeleted.index, prev.length);
      const next = [...prev];
      next.splice(insertAt, 0, lastDeleted.item);
      return next;
    });
    triggerRestoreHighlight(lastDeleted.item.id);
  };

  // Xóa 1 khoản chờ khỏi danh sách (lưu vào Undo stack)
  const handleDeletePendingItem = (id: string) => {
    playActionClick();
    triggerHaptic(10);
    const targetIndex = parsedPendingItems.findIndex((item) => item.id === id);
    if (targetIndex === -1) return;
    const targetItem = parsedPendingItems[targetIndex];
    setDeletedPendingStack((prev) => [...prev, { item: targetItem, index: targetIndex }]);
    setParsedPendingItems((prev) => prev.filter((item) => item.id !== id));
  };

  // Hoàn tác xóa khoản chờ gần nhất về đúng vị trí ban đầu
  const handleUndoDeletePending = () => {
    if (deletedPendingStack.length === 0) return;
    playActionClick();
    triggerHaptic(10);
    const lastDeleted = deletedPendingStack[deletedPendingStack.length - 1];
    setDeletedPendingStack((prev) => prev.slice(0, -1));
    setParsedPendingItems((prev) => {
      if (prev.some((item) => item.id === lastDeleted.item.id)) return prev;
      const insertAt = Math.min(lastDeleted.index, prev.length);
      const next = [...prev];
      next.splice(insertAt, 0, lastDeleted.item);
      return next;
    });
    triggerRestoreHighlight(lastDeleted.item.id);
  };

  const activeUndoCount =
    selectedPurpose === 'PENDING' ? deletedPendingStack.length : deletedTxStack.length;

  const lastDeletedLabel = useMemo(() => {
    if (selectedPurpose === 'PENDING') {
      const last = deletedPendingStack[deletedPendingStack.length - 1]?.item;
      if (!last) return '';
      const raw = last.name.trim() || last.categoryName || formatVND(last.amount);
      return raw.length > 36 ? `${raw.slice(0, 36)}…` : raw;
    }
    const last = deletedTxStack[deletedTxStack.length - 1]?.item;
    if (!last) return '';
    const raw = last.note.trim() || last.categoryName || formatVND(last.amount);
    return raw.length > 36 ? `${raw.slice(0, 36)}…` : raw;
  }, [selectedPurpose, deletedPendingStack, deletedTxStack]);

  const handleActiveUndo = () => {
    if (selectedPurpose === 'PENDING') {
      handleUndoDeletePending();
    } else {
      handleUndoDeleteTx();
    }
  };

  // Thống kê tổng tiền cho màn review giao dịch
  const selectedTxCount = parsedTransactions.filter((tx) => tx.selected).length;
  const totalExpenseAmount = parsedTransactions
    .filter((tx) => tx.selected && tx.type === 'EXPENSE')
    .reduce((sum, tx) => sum + tx.amount, 0);
  const totalCardExpenseAmount = parsedTransactions
    .filter((tx) => tx.selected && tx.type === 'EXPENSE' && tx.paymentMethod === 'CREDIT_CARD')
    .reduce((sum, tx) => sum + tx.amount, 0);
  const totalIncomeAmount = parsedTransactions
    .filter((tx) => tx.selected && tx.type === 'INCOME')
    .reduce((sum, tx) => sum + tx.amount, 0);

  // Áp dụng nhanh phương thức thanh toán (Tiền mặt hoặc 1 thẻ tín dụng) cho các giao dịch đang chọn
  const handleApplyPaymentMethodToSelected = (cardId: string | null) => {
    playActionClick();
    triggerHaptic(8);
    const chosenCard = cardId ? activeCreditCards.find((c) => c.id === cardId) : undefined;
    setParsedTransactions((prev) =>
      prev.map((tx) => {
        if (!tx.selected) return tx;
        if (tx.type === 'EXPENSE' && !tx.goalId) {
          return chosenCard
            ? {
                ...tx,
                paymentMethod: 'CREDIT_CARD',
                cardId: chosenCard.id,
                cardName: chosenCard.name
              }
            : {
                ...tx,
                paymentMethod: 'CASH',
                cardId: undefined,
                cardName: undefined
              };
        }
        if (tx.type === 'INCOME' && (tx.isCashback || tx.categoryId === 'cat_income_cashback') && chosenCard) {
          return {
            ...tx,
            paymentMethod: 'CREDIT_CARD',
            cardId: chosenCard.id,
            cardName: chosenCard.name,
            isCashback: true
          };
        }
        return tx;
      })
    );
  };

  // Thống kê cho khoản chờ
  const selectedPendingCount = parsedPendingItems.filter((p) => p.selected).length;
  const totalPendingAmount = parsedPendingItems
    .filter((p) => p.selected)
    .reduce((sum, p) => sum + p.amount, 0);

  // Phê duyệt & Lưu vào cơ sở dữ liệu
  const handleApproveAndSave = async () => {
    playActionClick();
    triggerHaptic(15);

    if (selectedPurpose === 'PENDING') {
      const itemsToSave = parsedPendingItems.filter((p) => p.selected && p.amount > 0);
      if (itemsToSave.length === 0) {
        showToast('Vui lòng chọn ít nhất 1 khoản chờ để lưu!', 'warning');
        return;
      }

      setIsSubmitting(true);
      try {
        const payload = itemsToSave.map((item) => ({
          name: item.name.trim(),
          amount: item.amount,
          type: 'EXPENSE' as const,
          categoryId: item.categoryId,
          categoryName: item.categoryName,
          categoryKey: item.categoryKey,
          dueDate: item.dueDate || '',
          assignedTo: (item.assignedTo as 'Chồng' | 'Vợ') || userRole,
          createdByUid: firebaseUser?.uid || '',
          createdByName: userRole,
          note: item.note.trim() || item.name.trim(),
          status: 'PENDING' as const
        }));

        await logBatchPendingExpenses(payload);
        clearAIBatchDraft(activeHousehold?.id);
        playSuccessChime();
        onClose();
      } catch (err) {
        console.error('Lỗi khi lưu khoản chờ theo lô:', err);
        showToast('Có lỗi xảy ra khi lưu khoản chờ. Vui lòng thử lại!', 'error');
      } finally {
        setIsSubmitting(false);
      }
    } else {
      const txsToSave = parsedTransactions.filter((tx) => tx.selected && tx.amount > 0);
      if (txsToSave.length === 0) {
        showToast('Vui lòng chọn ít nhất 1 giao dịch để lưu!', 'warning');
        return;
      }

      setIsSubmitting(true);
      try {
        const payload: Omit<Transaction, 'id' | 'createdAt' | 'timestamp'>[] = txsToSave.map((tx) => {
          const baseTx: Omit<Transaction, 'id' | 'createdAt' | 'timestamp'> = {
            amount: tx.amount,
            type: tx.type,
            categoryId: tx.categoryId,
            categoryName: tx.categoryName,
            categoryKey: tx.categoryKey,
            paidBy: tx.paidBy,
            paidByUid: firebaseUser?.uid || '',
            date: tx.date || getLocalDateString(),
            note: tx.note.trim(),
            goalId: tx.goalId,
            goalName: tx.goalName,
            debtPaymentType: tx.debtPaymentType
          };

          const isCashbackTx =
            tx.type === 'INCOME' && (tx.isCashback || tx.categoryId === 'cat_income_cashback');

          if (tx.type === 'EXPENSE' && tx.paymentMethod === 'CREDIT_CARD' && !tx.goalId) {
            const matchedCard = tx.cardId
              ? creditCards.find((c) => c.id === tx.cardId)
              : undefined;
            baseTx.paymentMethod = 'CREDIT_CARD';
            baseTx.isSettled = false;
            if (matchedCard) {
              baseTx.cardId = matchedCard.id;
              baseTx.cardName = matchedCard.name;
            } else if (tx.cardName) {
              baseTx.cardName = tx.cardName;
            }
          } else if (isCashbackTx) {
            const targetCard =
              (tx.cardId ? creditCards.find((c) => c.id === tx.cardId) : undefined) ||
              activeCreditCards[0];
            baseTx.paymentMethod = 'CREDIT_CARD';
            baseTx.isCashback = true;
            baseTx.applyToCardBalance = true;
            baseTx.isSettled = false;
            if (targetCard) {
              baseTx.cardId = targetCard.id;
              baseTx.cardName = targetCard.name;
            }
          } else {
            baseTx.paymentMethod = 'CASH';
          }

          return baseTx;
        });

        await logBatchTransactions(payload);
        clearAIBatchDraft(activeHousehold?.id);
        playSuccessChime();
        onClose();
      } catch (err) {
        console.error('Lỗi khi lưu giao dịch theo lô:', err);
        showToast('Có lỗi xảy ra khi lưu giao dịch. Vui lòng thử lại!', 'error');
      } finally {
        setIsSubmitting(false);
      }
    }
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={
        <div className="flex items-center gap-2">
          <span className="text-sm sm:text-base font-bold text-[#1C1917] tracking-tight">
            Nhập nhanh từ AI
          </span>
          <span className="text-[10px] font-bold font-mono px-2 py-0.5 rounded-full bg-[#E7EFEF] text-[#0F3D39] border border-[#0F3D39]/20">
            Smart JSON
          </span>
        </div>
      }
      subtitle="Chuyển ảnh chụp ngân hàng & hóa đơn thành giao dịch sổ cái"
      icon={
        <div className="w-10 h-10 rounded-2xl bg-[#0F3D39] text-[#FAF9F6] flex items-center justify-center shadow-xs">
          <Sparkles className="w-5 h-5 text-[#FEF3C7] stroke-[2.2]" />
        </div>
      }
      headerRight={
        hasDraftContent ? (
          <button
            type="button"
            disabled={isSubmitting}
            onClick={handleClearDraft}
            className="px-2.5 py-1.5 rounded-xl border border-[#E6E2DA] bg-[#FAF9F6] hover:bg-[#FEF2F2] hover:border-[#FECACA] text-[#78716C] hover:text-[#B91C1C] text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
            title="Xóa bản nháp đang lưu và làm mới"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Xóa nháp</span>
          </button>
        ) : undefined
      }
      maxWidth="sm:max-w-2xl lg:max-w-4xl"
      maxHeight="max-h-[92dvh] sm:max-h-[90vh]"
      bodyClassName="p-0 flex flex-col"
      footer={
        isReviewMode ? (
          <div className="bg-white">
            {activeUndoCount > 0 && (
              <div className="px-3 sm:px-4 py-2 bg-[#FAF9F6] border-b border-[#E6E2DA] flex items-center justify-between gap-2">
                <span className="text-[11px] text-[#78716C] truncate min-w-0">
                  Đã xóa: <strong className="text-[#1C1917] font-semibold">"{lastDeletedLabel}"</strong>
                </span>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleActiveUndo}
                  className="px-3 py-1.5 rounded-xl bg-white hover:bg-[#E7EFEF] border border-[#0F3D39]/30 text-[#0F3D39] text-[11px] font-bold flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer min-h-[34px] active:scale-95 disabled:opacity-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{activeUndoCount > 1 ? `Hoàn tác (${activeUndoCount})` : 'Hoàn tác'}</span>
                </button>
              </div>
            )}

            <div className="p-3 sm:p-4 bg-white border-t border-[#E6E2DA] flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => {
                  playActionClick();
                  triggerHaptic(8);
                  setIsReviewMode(false);
                }}
                className="px-3.5 py-2.5 rounded-xl border border-[#E6E2DA] hover:bg-[#FAF9F6] text-[#78716C] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer min-h-[42px]"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Dán lại</span>
              </button>

              <button
                type="button"
                disabled={
                  isSubmitting ||
                  (selectedPurpose === 'PENDING' ? selectedPendingCount === 0 : selectedTxCount === 0)
                }
                onClick={handleApproveAndSave}
                className={`flex-1 px-4 py-2.5 rounded-xl text-white text-xs font-bold flex items-center justify-center gap-2 shadow-2xs active:scale-95 transition-all cursor-pointer min-h-[42px] ${
                  selectedPurpose === 'PENDING'
                    ? 'bg-[#15803D] hover:bg-[#166534]'
                    : 'bg-[#0F3D39] hover:bg-[#174E4A]'
                } disabled:opacity-50 disabled:pointer-events-none`}
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Đang lưu dữ liệu...</span>
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4 stroke-[2.5]" />
                    <span>
                      Phê duyệt & Lưu (
                      {selectedPurpose === 'PENDING' ? selectedPendingCount : selectedTxCount})
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        ) : (
          activeTab === 'IMPORT' && (
            <div className="p-3 sm:p-4 bg-white border-t border-[#E6E2DA] flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  playActionClick();
                  triggerHaptic(8);
                  setActiveTab('PROMPT');
                }}
                className="px-3.5 py-2.5 rounded-xl border border-[#E6E2DA] hover:bg-[#FAF9F6] text-[#78716C] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer min-h-[42px]"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Xem câu lệnh AI</span>
              </button>

              <button
                type="button"
                onClick={handleParseData}
                disabled={!rawJsonInput.trim()}
                className="flex-1 px-4 py-2.5 rounded-xl bg-[#0F3D39] hover:bg-[#174E4A] text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-2xs active:scale-95 transition-all cursor-pointer min-h-[42px] disabled:opacity-50 disabled:pointer-events-none"
              >
                <Sparkles className="w-4 h-4 text-[#FEF3C7]" />
                <span>Phân tích & Xem trước</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )
        )
      }
    >
      <div className="flex-1 flex flex-col min-h-0">
        {isRestoredDraft && hasDraftContent && (
          <div className="px-3 py-2 bg-[#FEF3C7]/60 border-b border-[#FDE68A] flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#92400E]">
              <Info className="w-3.5 h-3.5 shrink-0 text-[#B45309]" />
              <span>Đã khôi phục bản nháp đang làm dở (tự động lưu).</span>
            </div>
            <button
              type="button"
              onClick={() => setIsRestoredDraft(false)}
              className="text-[11px] font-semibold text-[#92400E] hover:underline shrink-0 cursor-pointer"
            >
              Ẩn
            </button>
          </div>
        )}

        {/* THANH ĐIỀU HƯỚNG 2 TAB NẾU CHƯA Ở REVIEW MODE */}
        {!isReviewMode && (
          <div className="p-3 bg-[#FAF9F6] border-b border-[#E6E2DA] shrink-0">
            <div className="grid grid-cols-2 gap-2 bg-[#F5F3EF] p-1 rounded-2xl border border-[#E6E2DA]/80">
              <button
                type="button"
                onClick={() => {
                  playActionClick();
                  triggerHaptic(8);
                  setActiveTab('PROMPT');
                }}
                className={`py-2 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  activeTab === 'PROMPT'
                    ? 'bg-white text-[#0F3D39] shadow-2xs'
                    : 'text-[#78716C] hover:text-[#1C1917]'
                }`}
              >
                <FileCode className="w-3.5 h-3.5" />
                <span>1. Lấy câu lệnh Prompt</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  playActionClick();
                  triggerHaptic(8);
                  setActiveTab('IMPORT');
                }}
                className={`py-2 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  activeTab === 'IMPORT'
                    ? 'bg-white text-[#0F3D39] shadow-2xs'
                    : 'text-[#78716C] hover:text-[#1C1917]'
                }`}
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                <span>2. Dán & Phê duyệt</span>
              </button>
            </div>
          </div>
        )}

        {/* NỘI DUNG CHÍNH CUỘN MƯỢT MÀ */}
        <div className="p-4 sm:p-5 overflow-y-auto overscroll-contain touch-pan-y flex-1 space-y-4">
          {/* =========================================================================
              PHÂN VÙNG 1: REVIEW MODE (XEM TRƯỚC VÀ CHỈNH SỬA GIAO DỊCH)
              ========================================================================= */}
          {isReviewMode ? (
            <div className="space-y-4">
              {/* BANNER TÓM TẮT SỐ LIỆU */}
              <div className="p-3.5 rounded-2xl bg-[#FAF9F6] border border-[#E6E2DA] space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#0F3D39]" />
                    <span className="text-xs font-bold text-[#1C1917]">
                      {selectedPurpose === 'PENDING'
                        ? `${selectedPendingCount}/${parsedPendingItems.length} khoản chờ được chọn`
                        : `${selectedTxCount}/${parsedTransactions.length} giao dịch được chọn`}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={
                      selectedPurpose === 'PENDING'
                        ? handleToggleSelectAllPending
                        : handleToggleSelectAllTx
                    }
                    className="text-[11px] font-semibold text-[#0F3D39] hover:underline cursor-pointer"
                  >
                    {selectedPurpose === 'PENDING'
                      ? isAllPendingSelected
                        ? 'Bỏ chọn tất cả'
                        : 'Chọn tất cả'
                      : isAllTxSelected
                      ? 'Bỏ chọn tất cả'
                      : 'Chọn tất cả'}
                  </button>
                </div>

                {/* Tổng số tiền */}
                <div className="pt-2 border-t border-[#E6E2DA]/60 flex items-center justify-between text-xs font-mono">
                  {selectedPurpose === 'PENDING' ? (
                    <div className="flex items-center justify-between w-full">
                      <span className="text-[#78716C]">Tổng khoản chờ thanh toán:</span>
                      <span className="font-bold text-[#15803D] text-sm">
                        {formatVND(totalPendingAmount)}
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between w-full flex-wrap gap-2">
                      {totalExpenseAmount > 0 && (
                        <span>
                          Tổng chi: <strong className="text-[#B45309]">{formatVND(totalExpenseAmount)}</strong>
                        </span>
                      )}
                      {totalCardExpenseAmount > 0 && (
                        <span>
                          Quẹt thẻ: <strong className="text-[#3730A3]">{formatVND(totalCardExpenseAmount)}</strong>
                        </span>
                      )}
                      {totalIncomeAmount > 0 && (
                        <span>
                          Tổng thu: <strong className="text-[#047857]">+{formatVND(totalIncomeAmount)}</strong>
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Thanh gắn nhanh phương thức thanh toán / thẻ cho toàn bộ giao dịch đang chọn */}
                {selectedPurpose !== 'PENDING' && activeCreditCards.length > 0 && (
                  <div className="pt-2 border-t border-[#E6E2DA]/60 space-y-1.5">
                    <span className="text-[10px] font-bold text-[#78716C] uppercase tracking-wider block">
                      Gắn nhanh nguồn tiền cho các khoản đã chọn:
                    </span>
                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                      <button
                        type="button"
                        onClick={() => handleApplyPaymentMethodToSelected(null)}
                        className="px-2.5 py-1 rounded-xl text-[11px] font-semibold bg-white border border-[#E6E2DA] text-[#1C1917] hover:border-[#0F3D39] shrink-0 cursor-pointer active:scale-95 transition-all"
                      >
                        💵 Tiền mặt / CK
                      </button>
                      {activeCreditCards.map((card) => (
                        <button
                          key={card.id}
                          type="button"
                          onClick={() => handleApplyPaymentMethodToSelected(card.id)}
                          className="px-2.5 py-1 rounded-xl text-[11px] font-semibold bg-white border border-[#E6E2DA] text-[#1C1917] hover:border-[#0F3D39] shrink-0 inline-flex items-center gap-1 cursor-pointer active:scale-95 transition-all"
                        >
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: card.color || '#0F3D39' }}
                          />
                          <span>{card.name} ••{card.last4Digits}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Hướng dẫn thao tác nhanh */}
              <p className="text-[11px] text-[#78716C] px-1">
                💡 Bạn có thể chạm vào số tiền, ngày, danh mục, người chi hoặc thẻ tín dụng để chỉnh sửa trước khi phê duyệt lưu vào sổ cái.
              </p>

              {/* DANH SÁCH THẺ GIAO DỊCH (SỔ CÁI) */}
              {selectedPurpose !== 'PENDING' && (
                parsedTransactions.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[#E6E2DA] bg-[#FAF9F6] p-6 text-center space-y-2.5">
                    <p className="text-xs text-[#78716C]">Danh sách xem trước hiện đang trống.</p>
                    {activeUndoCount > 0 && (
                      <button
                        type="button"
                        onClick={handleUndoDeleteTx}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-[#E7EFEF] border border-[#0F3D39]/30 text-[#0F3D39] text-xs font-bold cursor-pointer transition-colors"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Hoàn tác mục vừa xóa</span>
                      </button>
                    )}
                  </div>
                ) : (
                <div className="space-y-3">
                  {parsedTransactions.map((tx) => {
                    const isExpense = tx.type === 'EXPENSE';

                    return (
                      <div
                        key={tx.id}
                        className={`p-3.5 rounded-2xl border transition-all space-y-3 ${
                          tx.selected
                            ? 'bg-white border-[#0F3D39]/30 shadow-2xs'
                            : 'bg-[#FAF9F6] border-[#E6E2DA] opacity-60'
                        } ${recentlyRestoredId === tx.id ? 'ring-2 ring-[#0F3D39]/30' : ''}`}
                      >
                        {/* Hàng 1: Checkbox, Phân loại Thu/Chi, Số tiền & Nút xóa */}
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={tx.selected}
                              onChange={(e) => handleUpdateTxField(tx.id, { selected: e.target.checked })}
                              className="w-4 h-4 rounded text-[#0F3D39] focus:ring-0 cursor-pointer"
                            />

                            {/* Toggle 1-chạm Thu / Chi */}
                            <button
                              type="button"
                              onClick={() => {
                                playActionClick();
                                triggerHaptic(8);
                                const nextType = isExpense ? 'INCOME' : 'EXPENSE';
                                const nextCat = categories.find((c) => c.type === nextType && !c.isArchived) || categories[0];
                                const isNextCashback = nextType === 'INCOME' && nextCat.id === 'cat_income_cashback';
                                handleUpdateTxField(tx.id, {
                                  type: nextType,
                                  categoryId: nextCat.id,
                                  categoryName: nextCat.name,
                                  categoryKey: nextCat.categoryKey,
                                  isCashback: isNextCashback || undefined,
                                  ...(nextType === 'INCOME' && !isNextCashback
                                    ? {
                                        paymentMethod: 'CASH',
                                        cardId: undefined,
                                        cardName: undefined
                                      }
                                    : {})
                                });
                              }}
                              className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border cursor-pointer active:scale-95 transition-transform ${
                                isExpense
                                  ? 'bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]'
                                  : 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]'
                              }`}
                              title="Chạm để chuyển đổi giữa Chi tiêu và Thu nhập"
                            >
                              {isExpense ? 'Chi tiêu' : 'Thu nhập'}
                            </button>
                          </div>

                          <div className="flex items-center gap-2">
                            {/* Ô nhập số tiền có phân cách hàng nghìn theo chuẩn tiền tệ */}
                            <div className="relative flex items-center">
                              <input
                                type="text"
                                inputMode="numeric"
                                value={tx.amount > 0 ? formatVND(tx.amount, false) : ''}
                                onChange={(e) => {
                                  const cleanDigits = e.target.value.replace(/\D/g, '');
                                  const num = cleanDigits ? parseInt(cleanDigits, 10) : 0;
                                  handleUpdateTxField(tx.id, { amount: num });
                                }}
                                className={`text-sm sm:text-base font-bold font-mono text-right w-28 sm:w-36 p-1.5 pr-5 rounded-xl border border-[#E6E2DA] bg-[#FAF9F6] focus:bg-white focus:border-[#0F3D39] outline-hidden ${
                                  isExpense ? 'text-[#B45309]' : 'text-[#047857]'
                                }`}
                                placeholder="0"
                              />
                              <span className="absolute right-1.5 text-[11px] font-mono text-[#A8A29E] pointer-events-none">
                                ₫
                              </span>
                            </div>

                            <button
                              type="button"
                              onClick={() => handleDeleteTxItem(tx.id)}
                              className="p-1.5 rounded-lg text-[#A8A29E] hover:text-[#DC2626] hover:bg-[#FEF2F2] transition-colors cursor-pointer"
                              title="Xóa giao dịch này"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {/* Hàng 2: Ghi chú */}
                        <div
                          className="auto-grow-textarea-wrap text-[11px] sm:text-xs leading-snug text-[#1C1917]"
                          data-replicated-value={tx.note}
                        >
                          <textarea
                            rows={2}
                            value={tx.note}
                            onChange={(e) => handleUpdateTxField(tx.id, { note: e.target.value })}
                            placeholder="Ghi chú nội dung giao dịch..."
                            className="auto-grow-textarea px-2.5 py-2 rounded-xl border border-[#E6E2DA] bg-white focus:border-[#0F3D39] outline-hidden text-[11px] sm:text-xs leading-snug text-[#1C1917] placeholder:text-[#A8A29E]"
                          />
                        </div>

                        {/* Hàng 3: Danh mục, Ngày & Người chi */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                          {/* Chọn Danh mục */}
                          <div className="flex items-center gap-1.5 bg-[#FAF9F6] p-1.5 rounded-xl border border-[#E6E2DA]">
                            <Tag className="w-3.5 h-3.5 text-[#78716C] shrink-0" />
                            <select
                              value={tx.categoryId}
                              onChange={(e) => {
                                const cat = categories.find((c) => c.id === e.target.value);
                                if (cat) {
                                  const isNextCashback = tx.type === 'INCOME' && cat.id === 'cat_income_cashback';
                                  handleUpdateTxField(tx.id, {
                                    categoryId: cat.id,
                                    categoryName: cat.name,
                                    categoryKey: cat.categoryKey,
                                    isCashback: isNextCashback || undefined,
                                    ...(isNextCashback
                                      ? {
                                          paymentMethod: 'CREDIT_CARD',
                                          cardId: tx.cardId || activeCreditCards[0]?.id,
                                          cardName: tx.cardName || activeCreditCards[0]?.name
                                        }
                                      : tx.type === 'INCOME'
                                      ? {
                                          paymentMethod: 'CASH',
                                          cardId: undefined,
                                          cardName: undefined
                                        }
                                      : {})
                                  });
                                }
                              }}
                              className="bg-transparent text-xs text-[#1C1917] font-semibold w-full outline-hidden cursor-pointer"
                            >
                              {categories
                                .filter((c) => c.type === tx.type && !c.isArchived)
                                .map((cat) => (
                                  <option key={cat.id} value={cat.id}>
                                    {cat.name}
                                  </option>
                                ))}
                            </select>
                          </div>

                          {/* Chọn Ngày */}
                          <div className="flex items-center gap-1.5 bg-[#FAF9F6] p-1.5 rounded-xl border border-[#E6E2DA]">
                            <Calendar className="w-3.5 h-3.5 text-[#78716C] shrink-0" />
                            <input
                              type="date"
                              value={tx.date}
                              onChange={(e) => handleUpdateTxField(tx.id, { date: e.target.value })}
                              className="bg-transparent text-xs text-[#1C1917] font-mono font-medium w-full outline-hidden cursor-pointer"
                            />
                          </div>

                          {/* Chọn Người chi (1-chạm toggle) */}
                          <div className="flex items-center gap-1.5 bg-[#FAF9F6] p-1 rounded-xl border border-[#E6E2DA] justify-between">
                            <div className="flex items-center gap-1 pl-1">
                              <User className="w-3.5 h-3.5 text-[#78716C]" />
                              <span className="text-[11px] text-[#78716C]">Người chi:</span>
                            </div>
                            <div className="flex items-center gap-1">
                              {['Chồng', 'Vợ'].map((role) => (
                                <button
                                  key={role}
                                  type="button"
                                  onClick={() => handleUpdateTxField(tx.id, { paidBy: role })}
                                  className={`px-2 py-0.5 text-[10px] font-bold rounded-lg transition-colors cursor-pointer ${
                                    tx.paidBy === role
                                      ? 'bg-[#0F3D39] text-white shadow-2xs'
                                      : 'text-[#78716C] hover:bg-white'
                                  }`}
                                >
                                  {role}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>

                        {/* Hàng 3.5: Nguồn thanh toán (Tiền mặt / Thẻ tín dụng) & Cảnh báo thanh toán sao kê */}
                        {tx.isPotentialSettlement && (() => {
                          const matchedGroup =
                            (tx.cardId
                              ? unsettledCardExpenses.find((g) => g.card.id === tx.cardId)
                              : undefined) ||
                            unsettledCardExpenses.find((g) =>
                              g.closedCycles.some((c) => Math.abs(c.netAmount - tx.amount) < 1000)
                            );
                          const matchedCycle =
                            matchedGroup?.closedCycles.find((c) => Math.abs(c.netAmount - tx.amount) < 1000) ||
                            matchedGroup?.closedCycles[0];
                          const canQuickSettle = Boolean(matchedGroup && matchedCycle);
                          return (
                            <div className="px-2.5 py-2 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] text-[11px] text-[#B45309] flex items-center justify-between gap-2 flex-wrap">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                <span>Nghi là trả sao kê thẻ tín dụng (tạm bỏ chọn để tránh đếm trùng với khoản quẹt thẻ).</span>
                              </div>
                              {canQuickSettle && matchedGroup && matchedCycle && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      const settleRole = tx.paidBy === 'Vợ' ? 'Vợ' : 'Chồng';
                                      await settleCard(
                                        matchedGroup.card.id,
                                        settleRole,
                                        'CYCLE',
                                        tx.date || getLocalDateString(),
                                        undefined,
                                        matchedCycle.cashbackTxs.map((cb) => cb.id),
                                        matchedCycle.cycleKey
                                      );
                                      handleDeleteTxItem(tx.id, { recordUndo: false });
                                    } catch (err) {
                                      console.error('Lỗi khi quyết toán nhanh từ dòng sao kê:', err);
                                    }
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-[#0F3D39] hover:bg-[#134E48] text-white text-[10px] font-bold shrink-0 cursor-pointer transition-colors"
                                >
                                  ✓ Quyết toán kỳ {matchedCycle.statementDate.slice(8, 10)}/{matchedCycle.statementDate.slice(5, 7)} thẻ {matchedGroup.card.name}
                                </button>
                              )}
                            </div>
                          );
                        })()}

                        {((isExpense && !tx.goalId) || (!isExpense && (tx.isCashback || tx.categoryId === 'cat_income_cashback'))) && (activeCreditCards.length > 0 || tx.paymentMethod === 'CREDIT_CARD') && (
                          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                            {isExpense && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateTxField(tx.id, {
                                    paymentMethod: 'CASH',
                                    cardId: undefined,
                                    cardName: undefined
                                  })
                                }
                                className={`px-2 py-1 rounded-xl text-[10px] font-semibold border shrink-0 transition-all cursor-pointer ${
                                  tx.paymentMethod !== 'CREDIT_CARD'
                                    ? 'bg-[#0F3D39] text-white border-[#0F3D39] shadow-2xs'
                                    : 'bg-[#FAF9F6] text-[#78716C] border-[#E6E2DA] hover:bg-white'
                                }`}
                              >
                                💵 Tiền mặt / CK
                              </button>
                            )}

                            {activeCreditCards.map((card) => {
                              const isCardSelected =
                                tx.paymentMethod === 'CREDIT_CARD' && tx.cardId === card.id;
                              return (
                                <button
                                  key={card.id}
                                  type="button"
                                  onClick={() =>
                                    handleUpdateTxField(tx.id, {
                                      paymentMethod: 'CREDIT_CARD',
                                      cardId: card.id,
                                      cardName: card.name
                                    })
                                  }
                                  className={`px-2 py-1 rounded-xl text-[10px] font-semibold border shrink-0 flex items-center gap-1 transition-all cursor-pointer ${
                                    isCardSelected
                                      ? 'text-white border-transparent shadow-2xs'
                                      : 'bg-[#FAF9F6] text-[#1C1917] border-[#E6E2DA] hover:bg-white'
                                  }`}
                                  style={isCardSelected ? { backgroundColor: card.color || '#0F3D39' } : {}}
                                >
                                  <CreditCardIcon className="w-3 h-3" />
                                  <span>{card.name} ••{card.last4Digits}</span>
                                </button>
                              );
                            })}

                            {tx.paymentMethod === 'CREDIT_CARD' && !tx.cardId && (
                              <span className="px-2 py-1 rounded-xl text-[10px] font-semibold bg-[#E0E7FF] text-[#3730A3] border border-[#C7D2FE] shrink-0 flex items-center gap-1">
                                <CreditCardIcon className="w-3 h-3" />
                                <span>{tx.cardName || 'Thẻ tín dụng'}</span>
                              </span>
                            )}
                          </div>
                        )}

                        {/* Hàng 4 (Tùy chọn): Gắn vào Khoản nợ & Phân loại Trả gốc / Trả lãi */}
                        {isExpense && debtGoals.length > 0 && (
                          <div className="pt-2 border-t border-[#F5F3EF] flex items-center justify-between gap-2 flex-wrap text-xs">
                            <div className="flex items-center gap-1.5 flex-1 min-w-[180px]">
                              <Target className="w-3.5 h-3.5 text-[#B45309] shrink-0" />
                              <select
                                value={tx.goalId || ''}
                                onChange={(e) => {
                                  const selectedId = e.target.value;
                                  if (!selectedId) {
                                    handleUpdateTxField(tx.id, {
                                      goalId: undefined,
                                      goalName: undefined,
                                      debtPaymentType: undefined
                                    });
                                  } else {
                                    const g = debtGoals.find((item) => item.id === selectedId);
                                    if (g) {
                                      const debtCat = categories.find(
                                        (c) => c.type === 'EXPENSE' && (c.id === 'cat_debt' || c.name.toLowerCase().includes('nợ'))
                                      );
                                      handleUpdateTxField(tx.id, {
                                        goalId: g.id,
                                        goalName: g.title,
                                        debtPaymentType: tx.debtPaymentType || 'PRINCIPAL',
                                        ...(debtCat
                                          ? {
                                              categoryId: debtCat.id,
                                              categoryName: debtCat.name,
                                              categoryKey: debtCat.categoryKey
                                            }
                                          : {})
                                      });
                                    }
                                  }
                                }}
                                className="bg-[#FAF9F6] border border-[#E6E2DA] p-1.5 rounded-xl text-xs text-[#1C1917] font-medium w-full outline-hidden cursor-pointer"
                              >
                                <option value="">-- Không gắn nợ --</option>
                                {debtGoals.map((g) => (
                                  <option key={g.id} value={g.id}>
                                    🎯 {g.title}
                                  </option>
                                ))}
                              </select>
                            </div>

                            {/* Toggle 1-chạm Trả gốc ↔ Trả lãi nếu đã gắn nợ */}
                            {tx.goalId && (
                              <div className="flex items-center gap-1 bg-[#FAF9F6] p-1 rounded-xl border border-[#E6E2DA]">
                                <button
                                  type="button"
                                  onClick={() => handleUpdateTxField(tx.id, { debtPaymentType: 'PRINCIPAL' })}
                                  className={`px-2 py-0.5 text-[10px] font-bold rounded-lg transition-colors cursor-pointer ${
                                    tx.debtPaymentType !== 'INTEREST'
                                      ? 'bg-[#0F3D39] text-white shadow-2xs'
                                      : 'text-[#78716C] hover:bg-white'
                                  }`}
                                  title="Giảm dư nợ gốc trên mục tiêu"
                                >
                                  Trả gốc
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleUpdateTxField(tx.id, { debtPaymentType: 'INTEREST' })}
                                  className={`px-2 py-0.5 text-[10px] font-bold rounded-lg transition-colors cursor-pointer ${
                                    tx.debtPaymentType === 'INTEREST'
                                      ? 'bg-[#B45309] text-white shadow-2xs'
                                      : 'text-[#78716C] hover:bg-white'
                                  }`}
                                  title="Ghi nhận tiền lãi (không trừ gốc)"
                                >
                                  Trả lãi
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                )
              )}

              {/* DANH SÁCH THẺ KHOẢN CHỜ THANH TOÁN (PENDING) */}
              {selectedPurpose === 'PENDING' && (
                parsedPendingItems.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[#E6E2DA] bg-[#FAF9F6] p-6 text-center space-y-2.5">
                    <p className="text-xs text-[#78716C]">Danh sách xem trước hiện đang trống.</p>
                    {activeUndoCount > 0 && (
                      <button
                        type="button"
                        onClick={handleUndoDeletePending}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-[#E7EFEF] border border-[#0F3D39]/30 text-[#0F3D39] text-xs font-bold cursor-pointer transition-colors"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Hoàn tác mục vừa xóa</span>
                      </button>
                    )}
                  </div>
                ) : (
                <div className="space-y-3">
                  {parsedPendingItems.map((item) => (
                    <div
                      key={item.id}
                      className={`p-3.5 rounded-2xl border transition-all space-y-3 ${
                        item.selected
                          ? 'bg-white border-[#15803D]/40 shadow-2xs'
                          : 'bg-[#FAF9F6] border-[#E6E2DA] opacity-60'
                      } ${recentlyRestoredId === item.id ? 'ring-2 ring-[#15803D]/30' : ''}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={item.selected}
                            onChange={(e) => handleUpdatePendingField(item.id, { selected: e.target.checked })}
                            className="w-4 h-4 rounded text-[#15803D] focus:ring-0 cursor-pointer"
                          />
                          <span className="text-xs font-bold text-[#1C1917]">Khoản cần trả</span>
                        </div>

                        <div className="flex items-center gap-2">
                          {/* Ô nhập số tiền có phân cách hàng nghìn theo chuẩn tiền tệ */}
                          <div className="relative flex items-center">
                            <input
                              type="text"
                              inputMode="numeric"
                              value={item.amount > 0 ? formatVND(item.amount, false) : ''}
                              onChange={(e) => {
                                const cleanDigits = e.target.value.replace(/\D/g, '');
                                const num = cleanDigits ? parseInt(cleanDigits, 10) : 0;
                                handleUpdatePendingField(item.id, { amount: num });
                              }}
                              className="text-sm sm:text-base font-bold font-mono text-right w-28 sm:w-36 p-1.5 pr-5 rounded-xl border border-[#E6E2DA] bg-[#FAF9F6] focus:bg-white focus:border-[#15803D] text-[#15803D] outline-hidden"
                              placeholder="0"
                            />
                            <span className="absolute right-1.5 text-[11px] font-mono text-[#A8A29E] pointer-events-none">
                              ₫
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeletePendingItem(item.id)}
                            className="p-1.5 rounded-lg text-[#A8A29E] hover:text-[#DC2626] hover:bg-[#FEF2F2] transition-colors cursor-pointer"
                            title="Xóa khoản chờ này"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {/* Tên khoản chi */}
                      <div
                        className="auto-grow-textarea-wrap text-[11px] sm:text-xs leading-snug font-semibold text-[#1C1917]"
                        data-replicated-value={item.name}
                      >
                        <textarea
                          rows={2}
                          value={item.name}
                          onChange={(e) => handleUpdatePendingField(item.id, { name: e.target.value })}
                          placeholder="Tên khoản chi (VD: Tiền điện sinh hoạt, Học phí...)"
                          className="auto-grow-textarea px-2.5 py-2 rounded-xl border border-[#E6E2DA] bg-white focus:border-[#15803D] outline-hidden text-[11px] sm:text-xs leading-snug font-semibold text-[#1C1917] placeholder:text-[#A8A29E]"
                        />
                      </div>

                      {/* Hạn thanh toán & Người chi */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                        <div className="flex items-center gap-1.5 bg-[#FAF9F6] p-1.5 rounded-xl border border-[#E6E2DA]">
                          <Calendar className="w-3.5 h-3.5 text-[#78716C] shrink-0" />
                          <span className="text-[11px] text-[#78716C] shrink-0">Hạn:</span>
                          <input
                            type="date"
                            value={item.dueDate}
                            onChange={(e) => handleUpdatePendingField(item.id, { dueDate: e.target.value })}
                            className="bg-transparent text-xs text-[#1C1917] font-mono w-full outline-hidden cursor-pointer"
                          />
                        </div>

                        <div className="flex items-center gap-1.5 bg-[#FAF9F6] p-1 rounded-xl border border-[#E6E2DA] justify-between">
                          <span className="text-[11px] text-[#78716C] pl-1">Phụ trách:</span>
                          <div className="flex items-center gap-1">
                            {['Chồng', 'Vợ'].map((role) => (
                              <button
                                key={role}
                                type="button"
                                onClick={() => handleUpdatePendingField(item.id, { assignedTo: role })}
                                className={`px-2 py-0.5 text-[10px] font-bold rounded-lg transition-colors cursor-pointer ${
                                  item.assignedTo === role
                                    ? 'bg-[#15803D] text-white shadow-2xs'
                                    : 'text-[#78716C] hover:bg-white'
                                }`}
                              >
                                {role}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
                )
              )}
            </div>
          ) : (
            <>
              {/* =========================================================================
                  PHÂN VÙNG 2: TAB 1 - LẤY CÂU LỆNH PROMPT GỬI CHO AI
                  ========================================================================= */}
              {activeTab === 'PROMPT' && (
                <div className="space-y-4">
                  {/* BỘ 6 NÚT CHỌN MỤC ĐÍCH */}
                  <div>
                    <label className="text-xs font-bold text-[#78716C] uppercase tracking-wider block mb-2 font-mono">
                      Chọn mục đích bạn muốn trích xuất:
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {AI_PROMPT_PURPOSES.map((p) => {
                        const isSelected = selectedPurpose === p.id;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => {
                              playActionClick();
                              triggerHaptic(8);
                              setSelectedPurpose(p.id);
                              if (p.id === 'CREDIT_CARD') {
                                setSelectedDefaultCardId((prev) => prev || activeCreditCards[0]?.id || null);
                              } else {
                                setSelectedDefaultCardId(null);
                              }
                            }}
                            className={`p-3 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between ${
                              isSelected
                                ? 'bg-white border-[#0F3D39] shadow-xs ring-1 ring-[#0F3D39]'
                                : 'bg-[#FAF9F6] border-[#E6E2DA] hover:bg-white'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded-md border ${p.colorClass}`}>
                                {p.badge}
                              </span>
                              {isSelected && <Check className="w-3.5 h-3.5 text-[#0F3D39] stroke-[2.5]" />}
                            </div>
                            <span className="text-xs font-bold text-[#1C1917] block">
                              {p.title}
                            </span>
                            <span className="text-[10px] text-[#78716C] mt-0.5 line-clamp-1">
                              {p.description}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* CHỌN THẺ TÍN DỤNG MẶC ĐỊNH (HIỂN THỊ KHI CHỌN SAO KÊ THẺ HOẶC CHI TIÊU KHI ĐÃ CÓ THẺ) */}
                  {(selectedPurpose === 'CREDIT_CARD' ||
                    ((selectedPurpose === 'EXPENSE' || selectedPurpose === 'ALL') && activeCreditCards.length > 0)) && (
                    <div className="p-3 rounded-2xl bg-[#FAF9F6] border border-[#E6E2DA] space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-[#1C1917] flex items-center gap-1.5">
                          <CreditCardIcon className="w-3.5 h-3.5 text-[#0F3D39]" />
                          <span>
                            {selectedPurpose === 'CREDIT_CARD'
                              ? 'Chọn thẻ tín dụng đang chụp sao kê:'
                              : 'Nguồn thanh toán mặc định (tùy chọn):'}
                          </span>
                        </span>
                      </div>

                      {activeCreditCards.length > 0 ? (
                        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              playActionClick();
                              triggerHaptic(8);
                              setSelectedDefaultCardId(null);
                            }}
                            className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold border shrink-0 transition-all cursor-pointer ${
                              selectedDefaultCardId === null
                                ? 'bg-[#0F3D39] text-white border-[#0F3D39] shadow-2xs'
                                : 'bg-white text-[#78716C] border-[#E6E2DA] hover:bg-[#F5F3EF]'
                            }`}
                          >
                            {selectedPurpose === 'CREDIT_CARD' ? '✨ Tự nhận theo ảnh' : '💵 Tiền mặt / Tự nhận'}
                          </button>
                          {activeCreditCards.map((card) => {
                            const isCardChosen = selectedDefaultCardId === card.id;
                            return (
                              <button
                                key={card.id}
                                type="button"
                                onClick={() => {
                                  playActionClick();
                                  triggerHaptic(8);
                                  setSelectedDefaultCardId(isCardChosen ? null : card.id);
                                }}
                                className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold border shrink-0 flex items-center gap-1.5 transition-all cursor-pointer ${
                                  isCardChosen
                                    ? 'text-white border-transparent shadow-2xs'
                                    : 'bg-white text-[#1C1917] border-[#E6E2DA] hover:bg-[#F5F3EF]'
                                }`}
                                style={isCardChosen ? { backgroundColor: card.color || '#0F3D39' } : {}}
                              >
                                <CreditCardIcon className="w-3 h-3" />
                                <span>{card.name} ••{card.last4Digits}</span>
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="text-[11px] text-[#78716C] leading-relaxed">
                          Gia đình chưa thêm thẻ tín dụng nào. Bạn vẫn có thể trích xuất sao kê để kiểm tra trước, hoặc tạo thẻ trong mục Thẻ tín dụng để theo dõi chu kỳ sao kê.
                        </p>
                      )}
                    </div>
                  )}

                  {/* NÚT COPY & MỞ GEMINI + NÚT CHỈ COPY */}
                  <div className="space-y-2">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <a
                        href="https://gemini.google.com/app"
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={handleCopyAndOpenGemini}
                        className="w-full min-h-[44px] py-3 px-4 rounded-2xl bg-[#0F3D39] hover:bg-[#174E4A] text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-2xs active:scale-98 transition-all cursor-pointer"
                      >
                        <Sparkles className="w-4 h-4 text-[#FEF3C7] shrink-0" />
                        <span>Copy & Mở Gemini</span>
                        <ExternalLink className="w-3.5 h-3.5 opacity-80 shrink-0" />
                      </a>

                      <button
                        type="button"
                        onClick={handleCopyPrompt}
                        className="w-full min-h-[44px] py-3 px-4 rounded-2xl bg-white hover:bg-[#FAF9F6] text-[#0F3D39] border border-[#0F3D39]/30 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-2xs active:scale-98 transition-all cursor-pointer"
                      >
                        {copiedPrompt ? (
                          <>
                            <Check className="w-4 h-4 text-[#047857] stroke-[2.5]" />
                            <span>Đã sao chép Prompt!</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-4 h-4" />
                            <span>Chỉ Copy Prompt</span>
                          </>
                        )}
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        playActionClick();
                        triggerHaptic(8);
                        setActiveTab('IMPORT');
                      }}
                      className="w-full min-h-[40px] py-2 px-3 rounded-xl border border-[#E6E2DA] hover:bg-[#FAF9F6] text-[#0F3D39] text-xs font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer"
                    >
                      <span>Tôi đã có dữ liệu JSON từ AI → Sang bước Dán dữ liệu</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* HƯỚNG DẪN 3 BƯỚC NHANH */}
                  <div className="p-3.5 rounded-2xl bg-[#FAF9F6] border border-[#E6E2DA] space-y-2 text-xs">
                    <div className="flex items-center gap-1.5 font-bold text-[#1C1917]">
                      <Info className="w-4 h-4 text-[#0F3D39]" />
                      <span>Cách dùng siêu tốc:</span>
                    </div>
                    <ol className="list-decimal list-inside space-y-1 text-[#78716C] text-[11px] leading-relaxed">
                      <li>
                        Bấm <strong>"Copy & Mở Gemini"</strong> (hoặc <strong>"Chỉ Copy Prompt"</strong> nếu dùng ChatGPT/Claude).
                      </li>
                      <li>
                        Trong Gemini, bấm <strong>Dán (Paste)</strong> câu lệnh vừa copy và đính kèm ảnh chụp màn hình ngân hàng / sao kê thẻ.
                      </li>
                      <li>
                        Khi AI trả về kết quả trong khung đen, bấm <strong>Copy code</strong>, rồi quay lại app chọn tab <strong>"2. Dán & Phê duyệt"</strong>!
                      </li>
                    </ol>
                  </div>

                  {/* KHUNG XEM TRƯỚC PROMPT ĐỘNG */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-[#78716C]">
                      <span>Xem nội dung câu lệnh đã tối ưu:</span>
                      <span className="font-mono text-[10px]">Tự động map danh mục gia đình</span>
                    </div>
                    <div className="p-3 rounded-2xl bg-[#F5F3EF] border border-[#E6E2DA] text-[11px] font-mono text-[#44403C] max-h-40 overflow-y-auto whitespace-pre-wrap leading-relaxed select-all">
                      {currentPrompt}
                    </div>
                  </div>
                </div>
              )}

              {/* =========================================================================
                  PHÂN VÙNG 3: TAB 2 - DÁN DỮ LIỆU JSON TỪ AI
                  ========================================================================= */}
              {activeTab === 'IMPORT' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-[#78716C] uppercase tracking-wider font-mono">
                      Dán kết quả JSON từ AI vào đây:
                    </label>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleLoadSampleData}
                        className="text-[11px] text-[#0F3D39] hover:underline font-semibold cursor-pointer"
                      >
                        Dữ liệu mẫu
                      </button>

                      <button
                        type="button"
                        onClick={handlePasteFromClipboard}
                        className="text-[11px] text-[#0F3D39] bg-[#E7EFEF] px-2 py-0.5 rounded-lg border border-[#0F3D39]/20 font-bold inline-flex items-center gap-1 cursor-pointer active:scale-95 transition-transform"
                      >
                        <ClipboardPaste className="w-3 h-3" />
                        <span>Dán từ bộ nhớ</span>
                      </button>
                    </div>
                  </div>

                  <div className="relative">
                    <textarea
                      rows={9}
                      value={rawJsonInput}
                      onChange={(e) => {
                        setRawJsonInput(e.target.value);
                        setParseError(null);
                      }}
                      placeholder={`Ví dụ dữ liệu JSON từ AI:\n\`\`\`json\n[\n  {\n    "date": "${new Date().getFullYear()}-11-06",\n    "amount": 55000,\n    "type": "EXPENSE",\n    "category": "Ăn uống",\n    "note": "Cà phê sáng Highlands",\n    "paidBy": "${userRole}"\n  }\n]\n\`\`\``}
                      className="w-full p-3 rounded-2xl border border-[#E6E2DA] bg-[#FAF9F6] focus:bg-white focus:border-[#0F3D39] text-xs font-mono text-[#1C1917] outline-hidden resize-none leading-relaxed"
                    />
                  </div>

                  {/* THÔNG BÁO LỖI NẾU PARSE THẤT BẠI */}
                  {parseError && (
                    <div className="p-3 rounded-2xl bg-[#FEF2F2] border border-[#FCA5A5] flex items-start gap-2.5 text-xs text-[#DC2626]">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div className="flex-1 leading-relaxed">
                        <strong className="block font-semibold">Không thể đọc dữ liệu:</strong>
                        <span>{parseError}</span>
                      </div>
                    </div>
                  )}

                  <div className="p-3 rounded-2xl bg-[#FAF9F6] border border-[#E6E2DA] text-[11px] text-[#78716C] flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#0F3D39] shrink-0" />
                    <span>
                      Hệ thống tự động lọc bỏ các đoạn text thừa, tự nhận diện codeblock markdown và tự động khớp danh mục thực tế của tổ ấm.
                    </span>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </BottomSheet>
  );
};
