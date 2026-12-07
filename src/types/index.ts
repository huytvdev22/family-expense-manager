/**
 * ĐỊNH NGHĨA DỮ LIỆU ĐA GIA ĐÌNH (MULTI-TENANT TYPES)
 * Tuân thủ tuyệt đối đặc tả tại docs/DATABASE_DESIGN.md
 */

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  role?: 'Chồng' | 'Vợ';
  householdIds: string[];
  activeHouseholdId: string;
  createdAt: string;
  updatedAt: number;
}

export interface Household {
  id: string;
  name: string;
  ownerUid: string;
  members: string[];
  memberNames: Record<string, string>; // UID -> Biệt danh ("Chồng", "Vợ"...)
  memberEmails: Record<string, string>; // UID -> Email
  memberPhotos?: Record<string, string>; // UID -> photoURL
  memberRoles?: Record<string, 'Chồng' | 'Vợ'>; // UID -> 'Chồng' | 'Vợ'
  currency: string;
  monthlyBudget: number;
  createdAt: string;
  updatedAt: number;
}

export type CategoryKey = 'ESSENTIAL' | 'LIVING' | 'UNEXPECTED' | 'SAVING' | 'INCOME' | 'OTHER';

export interface Category {
  id: string;
  name: string;
  type: 'EXPENSE' | 'INCOME';
  categoryKey: CategoryKey;
  icon: string;
  color: string;
  order: number;
  isDefault: boolean;
  monthlyLimit?: number;
  isArchived: boolean;
  createdAt: string;
}

export type PaymentMethod = 'CASH' | 'TRANSFER' | 'CREDIT_CARD';

export type DebtPaymentType = 'PRINCIPAL' | 'INTEREST';

export interface Transaction {
  id: string;
  amount: number;
  type: 'EXPENSE' | 'INCOME';
  categoryId: string;
  categoryName: string;
  categoryKey: CategoryKey;
  paidBy: string; // "Chồng" | "Vợ"
  paidByUid: string;
  note: string;
  date: string; // "YYYY-MM-DD"
  timestamp: number;
  createdAt: string;
  goalId?: string; // ID mục tiêu tài chính liên kết (nếu có)
  goalName?: string;
  debtPaymentType?: DebtPaymentType; // Phân loại trả nợ: 'PRINCIPAL' (Trả nợ gốc - mặc định) | 'INTEREST' (Trả tiền lãi - không trừ gốc)
  // Các trường bổ sung cho phương thức thanh toán & Thẻ tín dụng
  paymentMethod?: PaymentMethod;
  cardId?: string; // ID thẻ tín dụng liên kết nếu thanh toán qua thẻ
  cardName?: string; // Tên thẻ (VD: "HSBC Cash Back", "MSB Visa Online", "BIDV JCB")
  isSettled?: boolean; // Đối với giao dịch quẹt thẻ tín dụng: true = đã thanh toán sao kê, false = đang chờ quyết toán
  settledAt?: string; // Ngày thanh toán sao kê / ngày quyết toán ("YYYY-MM-DD")
  settledBy?: 'Chồng' | 'Vợ'; // Ai là người chi tiền thanh toán sao kê thẻ
  settlementBatchId?: string; // ID đợt quyết toán liên kết
  isCashback?: boolean; // Đánh dấu giao dịch thu nhập là tiền hoàn (Cashback) từ thẻ tín dụng
  applyToCardBalance?: boolean; // Có cấn trừ trực tiếp vào dư nợ kỳ thẻ hay không (mặc định true)
}

export type GoalType = 'DEBT_PAYOFF' | 'SAVINGS';

export interface NumpadPrefillConfig {
  goalId: string;
  goalTitle: string;
  goalType: GoalType;
  categoryId: string;
  txType: 'EXPENSE' | 'INCOME';
  debtPaymentType?: DebtPaymentType;
  note?: string;
}

export interface FinancialGoal {
  id: string;
  householdId: string;
  title: string; // Tên khoản nợ hoặc mục tiêu tích lũy (ví dụ: "Vay ngân hàng mua nhà")
  type: GoalType; // 'DEBT_PAYOFF' (Trả nợ) hoặc 'SAVINGS' (Tích lũy)
  initialAmount: number; // Số tiền gốc ban đầu (VD: 1.5 tỷ) hoặc vốn ban đầu
  currentAmount: number; // Dư nợ hiện tại (VD: 700 triệu) hoặc số tiền hiện đã tích lũy
  targetAmount: number; // Đích đến: 0đ đối với trả nợ, hoặc số tiền mong muốn đạt được
  monthlyTarget?: number; // Số tiền dự kiến trả gốc/tích lũy mỗi tháng (VD: 15 triệu)
  categoryKey?: CategoryKey;
  categoryId?: string;
  color: string;
  icon: string;
  note?: string;
  deadline?: string; // Hạn chót dự kiến nếu có ("YYYY-MM")
  status: 'ACTIVE' | 'COMPLETED' | 'ARCHIVED';
  createdAt: string;
  updatedAt: number;
}

export interface MonthlySummary {
  yearMonth: string; // "YYYY-MM"
  totalIncome: number;
  totalExpense: number;
  netSavings: number;
  savingsPercent: number;
  byCategory: Record<string, number>;
  byMember: Record<string, number>;
  transactionCount: number;
  updatedAt: number;
}

export interface Invitation {
  inviteCode: string;
  householdId: string;
  householdName: string;
  createdBy: string;
  createdByName: string;
  role: 'MEMBER' | 'ADMIN';
  expiresAt: number;
  usedBy: string | null;
  usedByEmail: string | null;
  status: 'PENDING' | 'ACCEPTED' | 'EXPIRED' | 'REVOKED';
  createdAt: string;
}

export interface QuickTagItem {
  id: string;
  label: string;
  emoji: string;
  categoryKey?: CategoryKey;
  categoryId: string;
  categoryName: string;
  type?: 'EXPENSE' | 'INCOME';
  defaultAmount?: number;
  order?: number;
  createdAt?: string;
}

export type CreditCardDueType = 'FIXED_DAY' | 'GRACE_PERIOD';

export interface CreditCard {
  id: string;
  householdId: string;
  name: string; // Tên thẻ hoặc ngân hàng (VD: "HSBC", "MSB", "BIDV JCB")
  last4Digits: string; // 4 số cuối (VD: "8828", "6512", "9366")
  color: string; // Mã màu hex đại diện thương hiệu
  statementDay: number; // Ngày chốt sao kê hàng tháng (VD: 20 hoặc 25)
  dueType?: CreditCardDueType; // 'FIXED_DAY' (mặc định) hoặc 'GRACE_PERIOD' (HSBC, Citi...)
  paymentDueDay: number; // Ngày đến hạn thanh toán hàng tháng (VD: 05) - dùng khi dueType === 'FIXED_DAY'
  daysAfterStatement?: number; // Số ngày thanh toán sau ngày sao kê (VD: 25 với thẻ 55 ngày của HSBC, 15 với thẻ 45 ngày)
  gracePeriodDays?: number; // Tổng số ngày miễn lãi tối đa (VD: 55 hoặc 45 để hiển thị UI)
  creditLimit?: number; // Hạn mức tín dụng (tùy chọn)
  isActive: boolean;
  createdAt: string;
  updatedAt: number;
}

export type CardStatementCycleStatus = 'CLOSED' | 'CLOSING_TODAY' | 'OPEN';

export interface CardStatementCycle {
  cycleKey: string; // "YYYY-MM-DD" (trùng statementDate)
  startDate: string; // "YYYY-MM-DD" (ngày bắt đầu kỳ, ngay sau ngày chốt kỳ trước)
  statementDate: string; // "YYYY-MM-DD" (ngày chốt sao kê của kỳ này)
  dueDate: string; // "YYYY-MM-DD" (hạn thanh toán của kỳ này)
  status: CardStatementCycleStatus;
  isClosed: boolean; // true nếu statementDate < today
  expenseTxs: Transaction[];
  grossAmount: number;
  cashbackTxs: Transaction[]; // Chỉ gồm cashback thuộc đúng kỳ này
  cashbackAmount: number;
  netAmount: number; // Math.max(0, grossAmount - cashbackAmount)
}

export interface UnsettledCardGroup {
  card: CreditCard;
  cycles: CardStatementCycle[]; // Danh sách từng kỳ sao kê độc lập (cũ -> mới)
  closedCycles: CardStatementCycle[]; // Các kỳ đã chốt (statementDate < today)
  openCycles: CardStatementCycle[]; // Các kỳ chưa chốt hoặc chốt hôm nay (statementDate >= today)
  unmatchedCashbackTxs: Transaction[]; // Cashback chưa tất toán nhưng kỳ đó không còn khoản chi (không trừ sang kỳ khác)
  currentStatementDate: string; // Ngày chốt sao kê của kỳ đã chốt gần nhất
  nextStatementDate: string; // Ngày chốt sao kê của kỳ đang tích lũy
  statementTxs: Transaction[]; // Toàn bộ giao dịch chi tiêu thuộc các kỳ đã chốt
  statementAmount: number; // Tổng thực trả của các kỳ đã chốt (sum closedCycles.netAmount)
  nextCycleTxs: Transaction[]; // Toàn bộ giao dịch chi tiêu thuộc các kỳ chưa chốt
  nextCycleAmount: number; // Tổng thực trả của các kỳ chưa chốt (sum openCycles.netAmount)
  transactions: Transaction[]; // Toàn bộ giao dịch chi tiêu quẹt thẻ chưa tất toán
  unsettledCashbackTxs: Transaction[]; // Toàn bộ cashback gắn với các kỳ chưa tất toán + unmatched
  totalGrossAmount: number; // Tổng chi tiêu gốc (sum cycles.grossAmount)
  totalCashbackAmount: number; // Tổng cashback được cấn trừ trong các kỳ (sum cycles.cashbackAmount)
  totalAmount: number; // Tổng dư nợ thẻ ròng (statementAmount + nextCycleAmount)
  currentDueDate: string; // Hạn sao kê kỳ đã chốt ưu tiên
  nextDueDate: string; // Hạn sao kê kỳ kế tiếp
}

export interface PendingExpense {
  id: string;
  householdId: string;
  amount: number;
  type: 'EXPENSE';
  categoryId: string;
  categoryName: string;
  categoryKey: CategoryKey;
  assignedTo: 'Chồng' | 'Vợ' | 'Cả hai';
  createdByUid: string;
  createdByName: string;
  note: string;
  dueDate: string; // "YYYY-MM-DD"
  goalId?: string;
  goalName?: string;
  debtPaymentType?: DebtPaymentType;
  status: 'PENDING' | 'PAID' | 'CANCELLED';
  paidAt?: string; // "YYYY-MM-DD"
  paidBy?: string; // "Chồng" | "Vợ"
  paidByUid?: string;
  transactionId?: string;
  // Các trường phân loại khoản chờ
  paymentType?: 'DIRECT' | 'CREDIT_CARD'; // 'DIRECT' = Hóa đơn trực tiếp, 'CREDIT_CARD' = Quẹt thẻ
  cardId?: string;
  cardName?: string;
  createdAt: string;
  updatedAt: number;
}

export interface SettlementBatchTxSnapshot {
  id: string;
  note: string;
  amount: number;
  date: string; // Ngày quẹt thẻ ("YYYY-MM-DD")
  categoryName: string;
  paidBy: string;
}

export interface SettlementBatch {
  id: string;
  householdId: string;
  cardId: string;
  cardName: string;
  cardColor?: string;
  last4Digits?: string;
  amount: number; // Tổng dư nợ các khoản quẹt thẻ trong đợt
  cashbackAmount?: number; // Tiền hoàn thẻ (Cashback) được khấu trừ trong đợt quyết toán
  netAmount?: number; // Số tiền thực trả sau khi trừ cashback (amount - cashbackAmount)
  cashbackTxId?: string; // ID giao dịch thu nhập Cashback được tạo tự động (nếu có)
  cashbackTxIds?: string[]; // Toàn bộ ID giao dịch cashback gắn với đợt quyết toán
  appliedCashbackTxIds?: string[]; // Các ID giao dịch cashback có sẵn được cấn trừ vào đợt này
  createdCashbackTxId?: string; // ID giao dịch cashback mới tạo ngay lúc quyết toán
  statementDate?: string; // Ngày chốt sao kê của kỳ quyết toán ("YYYY-MM-DD")
  cycleStartDate?: string; // Ngày bắt đầu kỳ quyết toán ("YYYY-MM-DD")
  dueDate?: string; // Hạn thanh toán của kỳ quyết toán ("YYYY-MM-DD")
  mode?: 'CYCLE' | 'STATEMENT_ONLY' | 'ALL'; // Chế độ quyết toán
  txIds: string[];
  settledAt: string; // Ngày quyết toán ("YYYY-MM-DD")
  settledBy: 'Chồng' | 'Vợ'; // Người quyết toán
  note?: string;
  createdAt: number;
  txSnapshots?: SettlementBatchTxSnapshot[];
}
