import type { Category, CategoryKey, CreditCard, FinancialGoal, DebtPaymentType, PaymentMethod } from '../types';
import { getLocalDateString } from './currency';

function stripVietnameseTones(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

export interface ParsedTransactionItem {
  id: string; // Tạm thời dùng cho danh sách review
  selected: boolean;
  amount: number;
  type: 'EXPENSE' | 'INCOME';
  categoryId: string;
  categoryName: string;
  categoryKey: CategoryKey;
  paidBy: string;
  date: string; // "YYYY-MM-DD"
  note: string;
  goalId?: string;
  goalName?: string;
  debtPaymentType?: DebtPaymentType;
  paymentMethod?: PaymentMethod;
  cardId?: string;
  cardName?: string;
  isCashback?: boolean;
  isPotentialSettlement?: boolean;
}

export interface ParsedPendingItem {
  id: string;
  selected: boolean;
  name: string;
  amount: number;
  dueDate: string; // "YYYY-MM-DD" hoặc ""
  categoryId: string;
  categoryName: string;
  categoryKey: CategoryKey;
  note: string;
  assignedTo: string;
}

export interface ParseResult<T> {
  success: boolean;
  items: T[];
  error?: string;
  rawCount?: number;
}

/**
 * Trích xuất chuỗi JSON từ văn bản (ưu tiên bóc tách codeblock markdown ```json ... ```)
 */
export function extractJsonFromText(rawText: string): string {
  if (!rawText) return '';
  const trimmed = rawText.trim();

  // 1. Tìm kiếm codeblock ```json ... ``` hoặc ``` ... ```
  const codeBlockMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (codeBlockMatch && codeBlockMatch[1]) {
    return codeBlockMatch[1].trim();
  }

  // 2. Tìm mảng JSON bắt đầu bằng '[' và kết thúc bằng ']'
  const firstBracket = trimmed.indexOf('[');
  const lastBracket = trimmed.lastIndexOf(']');
  if (firstBracket !== -1 && lastBracket !== -1 && lastBracket > firstBracket) {
    return trimmed.substring(firstBracket, lastBracket + 1).trim();
  }

  // 3. Tìm object JSON đơn bắt đầu bằng '{' và kết thúc bằng '}'
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.substring(firstBrace, lastBrace + 1).trim();
  }

  return trimmed;
}

/**
 * Chuẩn hóa chuỗi ngày bất kỳ về YYYY-MM-DD
 */
export function normalizeDateString(dateRaw?: string): string {
  if (!dateRaw || typeof dateRaw !== 'string') {
    return getLocalDateString();
  }
  const clean = dateRaw.trim();

  // Khớp YYYY-MM-DD hoặc YYYY/MM/DD
  const ymdMatch = clean.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (ymdMatch) {
    const [, y, m, d] = ymdMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  // Khớp DD/MM/YYYY hoặc DD-MM-YYYY
  const dmyMatch = clean.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (dmyMatch) {
    const [, d, m, y] = dmyMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  // Khớp DD/MM (không có năm -> lấy năm hiện tại)
  const dmMatch = clean.match(/^(\d{1,2})[-/.](\d{1,2})$/);
  if (dmMatch) {
    const [, d, m] = dmMatch;
    const currentYear = new Date().getFullYear();
    return `${currentYear}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  return getLocalDateString();
}

/**
 * Chuẩn hóa số tiền (chuyển chuỗi hoặc số âm thành số nguyên dương)
 */
export function normalizeAmount(amountRaw: unknown): number {
  if (typeof amountRaw === 'number') {
    return Math.abs(Math.round(amountRaw)) || 0;
  }
  if (typeof amountRaw === 'string') {
    // Loại bỏ dấu chấm, phẩy, đ, vnd, dấu cách
    const clean = amountRaw.replace(/[.,\sđVNDvnd+-]/g, '');
    const num = Number(clean);
    return isNaN(num) ? 0 : Math.abs(Math.round(num));
  }
  return 0;
}

/**
 * Tự động tìm kiếm và khớp Danh mục phù hợp trong tổ ấm
 */
export function findMatchingCategory(
  categoryNameOrKeyword: string | undefined,
  type: 'EXPENSE' | 'INCOME',
  categories: Category[]
): Category {
  const pool = categories.filter((c) => c.type === type && !c.isArchived);
  if (pool.length === 0) {
    // Fallback danh mục bất kỳ
    return categories[0] || {
      id: 'cat_other',
      name: 'Khác',
      type,
      categoryKey: 'OTHER' as CategoryKey,
      icon: 'more-horizontal',
      color: '#78716C',
      order: 99,
      isDefault: true,
      isArchived: false,
      createdAt: ''
    };
  }

  if (!categoryNameOrKeyword || typeof categoryNameOrKeyword !== 'string') {
    // Lấy danh mục mặc định hoặc đầu tiên
    return pool.find((c) => c.name.toLowerCase().includes('khác')) || pool[0];
  }

  const cleanKeyword = categoryNameOrKeyword.trim().toLowerCase();

  // 1. Khớp chính xác tên
  const exactMatch = pool.find((c) => c.name.toLowerCase() === cleanKeyword);
  if (exactMatch) return exactMatch;

  // 2. Khớp chuỗi con (includes)
  const includesMatch = pool.find(
    (c) => c.name.toLowerCase().includes(cleanKeyword) || cleanKeyword.includes(c.name.toLowerCase())
  );
  if (includesMatch) return includesMatch;

  // 3. Khớp một số từ khóa phổ biến trong tiếng Việt
  const keywordMappings: Record<string, string[]> = {
    'ăn uống': ['cơm', 'phở', 'bún', 'cà phê', 'cafe', 'ăn sáng', 'ăn trưa', 'ăn tối', 'nhậu', 'trà sữa', 'bánh'],
    'đi chợ': ['siêu thị', 'chợ', 'thịt', 'rau', 'cá', 'trái cây', 'winmart', 'coopmart', 'bách hóa xanh'],
    'điện nước': ['tiền điện', 'evn', 'tiền nước', 'internet', 'wifi', 'viettel', 'fpt', 'vnpt', 'rác'],
    'di chuyển': ['xăng', 'grab', 'be', 'taxi', 'gửi xe', 'bảo dưỡng xe', 'rửa xe', 'vé xe'],
    'mua sắm': ['shopee', 'lazada', 'tiki', 'quần áo', 'giày dép', 'mỹ phẩm', 'đồ dùng'],
    'nhà cửa': ['tiền nhà', 'thuê nhà', 'sửa nhà', 'chung cư', 'dịch vụ tòa nhà'],
    'lương': ['lương', 'salary', 'thu nhập', 'lương t', 'thù lao', 'tạm ứng']
  };

  for (const [catSubStr, keywords] of Object.entries(keywordMappings)) {
    if (keywords.some((kw) => cleanKeyword.includes(kw))) {
      const mapped = pool.find((c) => c.name.toLowerCase().includes(catSubStr));
      if (mapped) return mapped;
    }
  }

  // 4. Fallback danh mục "Khác" hoặc danh mục đầu tiên
  return pool.find((c) => c.name.toLowerCase().includes('khác')) || pool[0];
}

/**
 * Tìm kiếm thẻ tín dụng khớp theo tên thẻ hoặc 4 số cuối
 */
export function findMatchingCreditCard(
  cardHint: string | undefined,
  creditCards: CreditCard[]
): CreditCard | undefined {
  if (!cardHint || creditCards.length === 0) return undefined;
  const activePool = creditCards.filter((c) => c.isActive);
  const pool = activePool.length > 0 ? activePool : creditCards;
  const cleanHint = cardHint.trim().toLowerCase();
  if (!cleanHint) return undefined;

  // 1. Khớp chính xác ID hoặc tên thẻ
  const exactMatch = pool.find(
    (c) => c.id.toLowerCase() === cleanHint || c.name.toLowerCase() === cleanHint
  );
  if (exactMatch) return exactMatch;

  // 2. Khớp 4 số cuối (VD: "8828" hoặc "••8828")
  const digits = cleanHint.replace(/\D/g, '');
  if (digits.length >= 4) {
    const last4 = digits.slice(-4);
    const digitsMatch = pool.find((c) => c.last4Digits === last4);
    if (digitsMatch) return digitsMatch;
  }

  // 3. Khớp chuỗi con tên thẻ
  return pool.find(
    (c) => c.name.toLowerCase().includes(cleanHint) || cleanHint.includes(c.name.toLowerCase())
  );
}

/**
 * Chuẩn hóa chuỗi tiếng Việt để so khớp tên thành viên (lowercase + bỏ dấu)
 */
function normalizeTextForMatch(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ');
}

/**
 * Ánh xạ tên người chi/nhận từ AI (có thể là "Chồng"/"Vợ" hoặc tên thật như "Quỳnh Như Đỗ") về vai trò chuẩn
 */
export function resolveMemberRole(
  rawValue: string,
  defaultRole: 'Chồng' | 'Vợ' = 'Chồng',
  memberRoleMap?: Record<string, 'Chồng' | 'Vợ'>
): 'Chồng' | 'Vợ' {
  const trimmed = rawValue.trim();
  if (!trimmed) return defaultRole;

  const lower = trimmed.toLowerCase();
  const normalized = normalizeTextForMatch(trimmed);

  // 1. Đối chiếu theo tên thành viên thực tế trong tổ ấm (ưu tiên khớp chính xác rồi mới đến chuỗi con)
  if (memberRoleMap) {
    const entries = Object.entries(memberRoleMap)
      .map(([name, role]) => ({
        normalizedName: normalizeTextForMatch(name),
        role
      }))
      .filter((entry) => entry.normalizedName.length >= 2);

    const exact = entries.find((entry) => entry.normalizedName === normalized);
    if (exact) return exact.role;

    const partial = entries.find(
      (entry) =>
        normalized.includes(entry.normalizedName) || entry.normalizedName.includes(normalized)
    );
    if (partial) return partial.role;
  }

  // 2. Đối chiếu từ khóa vai trò chuẩn (có dấu & không dấu)
  if (lower.includes('vợ') || /\b(vo|wife)\b/.test(normalized)) {
    return 'Vợ';
  }
  if (lower.includes('chồng') || /\b(chong|husband)\b/.test(normalized)) {
    return 'Chồng';
  }

  return defaultRole;
}

/**
 * Phân tích chuỗi JSON AI thành danh sách giao dịch Sổ cái
 */
export function parseAITransactionsJson(
  rawInput: string,
  categories: Category[],
  debtGoals: FinancialGoal[] = [],
  defaultRole: 'Chồng' | 'Vợ' = 'Chồng',
  creditCards: CreditCard[] = [],
  defaultCardId?: string | null,
  memberRoleMap?: Record<string, 'Chồng' | 'Vợ'>
): ParseResult<ParsedTransactionItem> {
  const cleanJson = extractJsonFromText(rawInput);
  if (!cleanJson) {
    return {
      success: false,
      items: [],
      error: 'Vui lòng dán dữ liệu JSON vào ô nhập liệu.'
    };
  }

  let parsedData: unknown;
  try {
    parsedData = JSON.parse(cleanJson);
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      items: [],
      error: `Cú pháp JSON không hợp lệ: ${errorMsg}. Bạn hãy kiểm tra đã copy đầy đủ dấu ngoặc [ ... ] từ AI chưa nhé!`
    };
  }

  const rawArray = Array.isArray(parsedData) ? parsedData : [parsedData];
  if (rawArray.length === 0) {
    return {
      success: false,
      items: [],
      error: 'Dữ liệu JSON là mảng rỗng, không tìm thấy giao dịch nào.'
    };
  }

  const validItems: ParsedTransactionItem[] = [];

  rawArray.forEach((item: Record<string, unknown>, index) => {
    if (!item || typeof item !== 'object') return;

    // Xác định loại (EXPENSE / INCOME)
    let type: 'EXPENSE' | 'INCOME' = 'EXPENSE';
    const rawType = String(item.type || item.loai || '').toUpperCase();
    if (rawType.includes('INCOME') || rawType.includes('THU') || String(item.amount).startsWith('+')) {
      type = 'INCOME';
    }

    const amount = normalizeAmount(item.amount || item.soTien || item.tien);
    if (amount <= 0) return; // Bỏ qua giao dịch 0đ

    const date = normalizeDateString(String(item.date || item.ngay || ''));
    const note = String(item.note || item.ghiChu || item.noiDung || item.category || '').trim();

    // Xác định người chi / nhận (hỗ trợ cả "Chồng"/"Vợ" lẫn tên thật của thành viên)
    const rawPaidBy = String(item.paidBy || item.nguoiChi || item.nguoiNhan || '').trim();
    const paidBy = resolveMemberRole(rawPaidBy, defaultRole, memberRoleMap);

    // Nhận diện khoản nợ nếu có
    const rawGoalName = String(item.goalName || item.goal || item.khoanNo || '').trim();
    let goalId: string | undefined = undefined;
    let goalName: string | undefined = undefined;
    let debtPaymentType: DebtPaymentType | undefined = undefined;

    // Tìm khoản nợ khớp
    const matchedDebt = debtGoals.find((g) => {
      if (g.type !== 'DEBT_PAYOFF') return false;
      const titleLower = g.title.toLowerCase();
      if (rawGoalName && (titleLower.includes(rawGoalName.toLowerCase()) || rawGoalName.toLowerCase().includes(titleLower))) {
        return true;
      }
      if (note && titleLower.includes(note.toLowerCase())) {
        return true;
      }
      return false;
    });

    if (matchedDebt) {
      goalId = matchedDebt.id;
      goalName = matchedDebt.title;
      type = 'EXPENSE'; // Trả nợ luôn là chi phí

      // Xác định Trả gốc hay Trả lãi
      const rawPaymentType = String(item.debtPaymentType || item.loaiTraNo || item.phanLoaiNo || '').toUpperCase();
      const noteLower = note.toLowerCase();
      if (
        rawPaymentType.includes('INTEREST') ||
        rawPaymentType.includes('LAI') ||
        noteLower.includes('lãi') ||
        noteLower.includes('lai') ||
        noteLower.includes('interest')
      ) {
        debtPaymentType = 'INTEREST';
      } else {
        debtPaymentType = 'PRINCIPAL';
      }
    }

    // Nhận diện thẻ tín dụng / phương thức thanh toán & hoàn tiền (Cashback)
    const rawPaymentMethod = String(item.paymentMethod || item.phuongThuc || '').trim().toUpperCase();
    const rawCardName = String(item.cardName || item.the || item.tenThe || '').trim();
    const rawIsCashback = item.isCashback === true || String(item.isCashback).toLowerCase() === 'true';
    const rawCatLower = String(item.category || item.danhMuc || item.phanLoai || '').toLowerCase();
    const noteLowerForCard = note.toLowerCase();
    const noteNormalized = stripVietnameseTones(noteLowerForCard);

    // Nhận diện khoản nghi là thanh toán sao kê / trả dư nợ thẻ tín dụng (trên sao kê ngân hàng hoặc sao kê thẻ "PAYMENT - THANK YOU")
    const isPotentialSettlement =
      item.isCardSettlement === true ||
      String(item.isCardSettlement).toLowerCase() === 'true' ||
      /thanh\s*toan\s*(du\s*no\s*)?(sao\s*ke\s*)?the(\s*tin\s*dung)?|tra\s*(du\s*)?no\s*the|tat\s*toan\s*the|sao\s*ke\s*the|payment[\s\-_]*thank\s*you|card\s*settlement/i.test(
        noteNormalized
      );

    const isCashback =
      !isPotentialSettlement &&
      type === 'INCOME' &&
      (rawIsCashback ||
        rawCatLower.includes('hoàn tiền') ||
        rawCatLower.includes('cashback') ||
        noteLowerForCard.includes('cashback') ||
        noteNormalized.includes('hoan tien'));

    const isExplicitCash =
      rawPaymentMethod === 'CASH' ||
      rawPaymentMethod === 'TIEN MAT' ||
      rawPaymentMethod === 'TIEN_MAT';

    const isCreditCardFlag =
      !isExplicitCash &&
      (rawPaymentMethod.includes('CREDIT') ||
        rawPaymentMethod.includes('CARD') ||
        rawPaymentMethod.includes('THE') ||
        Boolean(rawCardName) ||
        isCashback ||
        Boolean(defaultCardId));

    const activeCards = creditCards.filter((c) => c.isActive);
    const fallbackCard =
      (defaultCardId ? activeCards.find((c) => c.id === defaultCardId) || creditCards.find((c) => c.id === defaultCardId) : undefined) ||
      (isCreditCardFlag && activeCards.length === 1 ? activeCards[0] : undefined);

    const matchedCard = !isExplicitCash
      ? findMatchingCreditCard(rawCardName, creditCards) ||
        (isCreditCardFlag ? findMatchingCreditCard(note, creditCards) || fallbackCard : undefined)
      : undefined;

    // Giao dịch là thẻ tín dụng khi: không bị ép CASH, không gắn nợ vay, không phải dòng thanh toán sao kê, và có thẻ khớp hoặc đánh dấu CREDIT_CARD/Cashback
    const useCreditCard =
      !goalId &&
      !isExplicitCash &&
      !isPotentialSettlement &&
      ((type === 'EXPENSE' && (Boolean(matchedCard) || rawPaymentMethod.includes('CREDIT'))) || isCashback);

    const paymentMethod: PaymentMethod = useCreditCard ? 'CREDIT_CARD' : 'CASH';
    const cardId = useCreditCard || isPotentialSettlement ? matchedCard?.id : undefined;
    const cardName = useCreditCard || isPotentialSettlement ? (matchedCard?.name || rawCardName || undefined) : undefined;

    // Map danh mục (nếu có gắn nợ thì ưu tiên danh mục Trả nợ ngân hàng; nếu hoàn tiền thẻ ưu tiên Hoàn tiền thẻ)
    let matchedCategory: Category;
    if (isCashback) {
      const cashbackCat = categories.find((c) => c.id === 'cat_income_cashback');
      matchedCategory = cashbackCat || findMatchingCategory(String(item.category || 'Hoàn tiền thẻ'), 'INCOME', categories);
    } else {
      const rawCatName = goalId
        ? 'Trả nợ ngân hàng'
        : String(item.category || item.danhMuc || item.phanLoai || note || '');
      matchedCategory = findMatchingCategory(rawCatName, type, categories);
    }

    validItems.push({
      id: `ai_tx_${Date.now()}_${index}`,
      selected: !isPotentialSettlement,
      amount,
      type,
      categoryId: matchedCategory.id,
      categoryName: matchedCategory.name,
      categoryKey: matchedCategory.categoryKey || 'OTHER',
      paidBy,
      date,
      note,
      goalId,
      goalName,
      debtPaymentType,
      paymentMethod,
      cardId,
      cardName,
      isCashback: isCashback || undefined,
      isPotentialSettlement: isPotentialSettlement || undefined
    });
  });

  if (validItems.length === 0) {
    return {
      success: false,
      items: [],
      error: 'Không trích xuất được giao dịch hợp lệ nào có số tiền lớn hơn 0đ. Vui lòng kiểm tra lại cấu trúc dữ liệu JSON.'
    };
  }

  return {
    success: true,
    items: validItems,
    rawCount: rawArray.length
  };
}

/**
 * Phân tích chuỗi JSON AI thành danh sách Khoản chờ thanh toán (Pending Expenses)
 */
export function parseAIPendingExpensesJson(
  rawInput: string,
  categories: Category[],
  defaultRole: 'Chồng' | 'Vợ' = 'Chồng',
  memberRoleMap?: Record<string, 'Chồng' | 'Vợ'>
): ParseResult<ParsedPendingItem> {
  const cleanJson = extractJsonFromText(rawInput);
  if (!cleanJson) {
    return {
      success: false,
      items: [],
      error: 'Vui lòng dán dữ liệu JSON vào ô nhập liệu.'
    };
  }

  let parsedData: unknown;
  try {
    parsedData = JSON.parse(cleanJson);
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      items: [],
      error: `Cú pháp JSON không hợp lệ: ${errorMsg}. Vui lòng kiểm tra lại cấu trúc JSON!`
    };
  }

  const rawArray = Array.isArray(parsedData) ? parsedData : [parsedData];
  if (rawArray.length === 0) {
    return {
      success: false,
      items: [],
      error: 'Dữ liệu JSON là mảng rỗng, không tìm thấy khoản chờ nào.'
    };
  }

  const validItems: ParsedPendingItem[] = [];

  rawArray.forEach((item: Record<string, unknown>, index) => {
    if (!item || typeof item !== 'object') return;

    const amount = normalizeAmount(item.amount || item.soTien || item.tien);
    if (amount <= 0) return;

    const name = String(item.title || item.name || item.ten || item.note || item.category || 'Khoản chi dự kiến').trim();
    const dueDateRaw = String(item.dueDate || item.hanThanhToan || item.ngay || '');
    const dueDate = dueDateRaw ? normalizeDateString(dueDateRaw) : '';
    const note = String(item.note || item.ghiChu || item.noiDung || '').trim();

    const rawAssignedTo = String(item.assignedTo || item.paidBy || item.nguoiChi || '').trim();
    const assignedTo = resolveMemberRole(rawAssignedTo, defaultRole, memberRoleMap);

    const rawCatName = String(item.category || item.danhMuc || name);
    const matchedCategory = findMatchingCategory(rawCatName, 'EXPENSE', categories);

    validItems.push({
      id: `ai_pending_${Date.now()}_${index}`,
      selected: true,
      name,
      amount,
      dueDate,
      categoryId: matchedCategory.id,
      categoryName: matchedCategory.name,
      categoryKey: matchedCategory.categoryKey || 'OTHER',
      note,
      assignedTo
    });
  });

  if (validItems.length === 0) {
    return {
      success: false,
      items: [],
      error: 'Không trích xuất được khoản chờ thanh toán hợp lệ nào có số tiền lớn hơn 0đ.'
    };
  }

  return {
    success: true,
    items: validItems,
    rawCount: rawArray.length
  };
}

