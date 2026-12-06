import type { AIPromptPurpose } from './aiPrompts';
import type { ParsedPendingItem, ParsedTransactionItem } from './jsonTransactionParser';

export interface AIBatchDraft {
  activeTab: 'PROMPT' | 'IMPORT';
  selectedPurpose: AIPromptPurpose;
  selectedDefaultCardId: string | null;
  rawJsonInput: string;
  isReviewMode: boolean;
  parsedTransactions: ParsedTransactionItem[];
  parsedPendingItems: ParsedPendingItem[];
  updatedAt: number;
}

export const AI_DRAFT_CHANGED_EVENT = 'harmony-ai-draft-changed';

const getDraftStorageKey = (householdId?: string | null): string =>
  `harmony_ai_batch_draft_${householdId || 'default'}`;

export const hasMeaningfulAIBatchDraft = (
  draft: Pick<AIBatchDraft, 'rawJsonInput' | 'parsedTransactions' | 'parsedPendingItems'>
): boolean => {
  return (
    draft.rawJsonInput.trim().length > 0 ||
    draft.parsedTransactions.length > 0 ||
    draft.parsedPendingItems.length > 0
  );
};

const emitDraftChanged = (): void => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AI_DRAFT_CHANGED_EVENT));
  }
};

export const loadAIBatchDraft = (householdId?: string | null): AIBatchDraft | null => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(getDraftStorageKey(householdId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AIBatchDraft>;
    if (!parsed || typeof parsed !== 'object') return null;

    const draft: AIBatchDraft = {
      activeTab: parsed.activeTab === 'IMPORT' ? 'IMPORT' : 'PROMPT',
      selectedPurpose: parsed.selectedPurpose || 'EXPENSE',
      selectedDefaultCardId: parsed.selectedDefaultCardId ?? null,
      rawJsonInput: typeof parsed.rawJsonInput === 'string' ? parsed.rawJsonInput : '',
      isReviewMode: Boolean(parsed.isReviewMode),
      parsedTransactions: Array.isArray(parsed.parsedTransactions) ? parsed.parsedTransactions : [],
      parsedPendingItems: Array.isArray(parsed.parsedPendingItems) ? parsed.parsedPendingItems : [],
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now()
    };

    if (!hasMeaningfulAIBatchDraft(draft)) {
      return null;
    }

    // Nếu đang ở review mode nhưng danh sách rỗng thì quay về tab nhập
    if (
      draft.isReviewMode &&
      draft.parsedTransactions.length === 0 &&
      draft.parsedPendingItems.length === 0
    ) {
      draft.isReviewMode = false;
    }

    return draft;
  } catch {
    return null;
  }
};

export const saveAIBatchDraft = (
  householdId: string | null | undefined,
  draft: Omit<AIBatchDraft, 'updatedAt'>
): void => {
  if (typeof window === 'undefined') return;
  try {
    const key = getDraftStorageKey(householdId);
    if (!hasMeaningfulAIBatchDraft(draft)) {
      if (window.localStorage.getItem(key) !== null) {
        window.localStorage.removeItem(key);
        emitDraftChanged();
      }
      return;
    }

    const payload: AIBatchDraft = {
      ...draft,
      updatedAt: Date.now()
    };
    window.localStorage.setItem(key, JSON.stringify(payload));
    emitDraftChanged();
  } catch {
    // Bỏ qua lỗi quota hoặc private mode để không làm gián đoạn trải nghiệm
  }
};

export const clearAIBatchDraft = (householdId?: string | null): void => {
  if (typeof window === 'undefined') return;
  try {
    const key = getDraftStorageKey(householdId);
    if (window.localStorage.getItem(key) !== null) {
      window.localStorage.removeItem(key);
      emitDraftChanged();
    }
  } catch {
    // Bỏ qua lỗi truy cập storage
  }
};
