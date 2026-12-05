import type { Category, CreditCard, FinancialGoal } from '../types';

export type AIPromptPurpose = 'EXPENSE' | 'CREDIT_CARD' | 'INCOME' | 'PENDING' | 'DEBT_PAYMENT' | 'ALL';

export interface AIPromptPurposeOption {
  id: AIPromptPurpose;
  title: string;
  badge: string;
  description: string;
  colorClass: string;
}

export const AI_PROMPT_PURPOSES: AIPromptPurposeOption[] = [
  {
    id: 'EXPENSE',
    title: 'Khoản chi tiêu',
    badge: 'Chi tiêu',
    description: 'Trích xuất lịch sử trừ tiền ngân hàng, bill mua sắm, chuyển khoản...',
    colorClass: 'bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]'
  },
  {
    id: 'CREDIT_CARD',
    title: 'Sao kê thẻ tín dụng',
    badge: 'Thẻ tín dụng',
    description: 'Trích xuất giao dịch quẹt thẻ, tự lọc dòng trả nợ thẻ cũ & hoàn tiền...',
    colorClass: 'bg-[#E0E7FF] text-[#3730A3] border-[#C7D2FE]'
  },
  {
    id: 'DEBT_PAYMENT',
    title: 'Trả nợ vay (Gốc / Lãi)',
    badge: 'Khoản nợ',
    description: 'Trích xuất lịch sử trả nợ ngân hàng, tự phân biệt tiền gốc và tiền lãi...',
    colorClass: 'bg-[#FFFBEB] text-[#B45309] border-[#B45309]/30'
  },
  {
    id: 'INCOME',
    title: 'Khoản thu nhập',
    badge: 'Thu nhập',
    description: 'Trích xuất tiền lương, thưởng, tiền nhận chuyển khoản...',
    colorClass: 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]'
  },
  {
    id: 'PENDING',
    title: 'Khoản chờ thanh toán',
    badge: 'Hóa đơn chờ',
    description: 'Trích xuất tiền điện, nước, internet, học phí, tiền vay sắp tới...',
    colorClass: 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]'
  },
  {
    id: 'ALL',
    title: 'Tổng hợp cả Thu & Chi',
    badge: 'Cả Thu & Chi',
    description: 'Trích xuất sao kê ngân hàng có cả biến động tăng và giảm...',
    colorClass: 'bg-[#E7EFEF] text-[#0F3D39] border-[#0F3D39]/20'
  }
];

interface GeneratePromptParams {
  purpose: AIPromptPurpose;
  categories: Category[];
  debtGoals?: FinancialGoal[];
  creditCards?: CreditCard[];
  defaultCardId?: string | null;
  memberNames?: string[];
  currentRole?: 'Chồng' | 'Vợ';
}

/**
 * Sinh Prompt chuẩn cho AI (ChatGPT, Gemini, Claude)
 * Tự động chèn danh sách danh mục thực tế của tổ ấm, thẻ tín dụng, các khoản nợ và vai trò thành viên
 */
export function generateAIPrompt({
  purpose,
  categories,
  debtGoals = [],
  creditCards = [],
  defaultCardId = null,
  memberNames = ['Chồng', 'Vợ'],
  currentRole = 'Chồng'
}: GeneratePromptParams): string {
  const currentYear = new Date().getFullYear();

  // Lọc danh mục theo mục đích
  const expenseCategories = categories
    .filter((c) => c.type === 'EXPENSE' && !c.isArchived)
    .map((c) => c.name);

  const incomeCategories = categories
    .filter((c) => c.type === 'INCOME' && !c.isArchived)
    .map((c) => c.name);

  // Danh sách các khoản nợ hiện có của gia đình
  const activeDebtTitles = debtGoals
    .filter((g) => g.type === 'DEBT_PAYOFF')
    .map((g) => g.title);

  const debtListStr = activeDebtTitles.length > 0
    ? activeDebtTitles.join(', ')
    : 'Vay ngân hàng mua nhà, Vay mua xe, Khoản nợ gia đình';

  // Danh sách thẻ tín dụng đang hoạt động
  const activeCards = creditCards.filter((c) => c.isActive);
  const selectedCard = defaultCardId ? activeCards.find((c) => c.id === defaultCardId) : undefined;
  const cardListStr = activeCards.length > 0
    ? activeCards.map((c) => `${c.name} (••${c.last4Digits})`).join(', ')
    : '';
  const sampleCardName = selectedCard?.name || activeCards[0]?.name || '';

  const activeMembersStr = memberNames.join(' / ');

  // 1. MỤC ĐÍCH: SAO KÊ THẺ TÍN DỤNG
  if (purpose === 'CREDIT_CARD') {
    const catListStr = expenseCategories.length > 0
      ? expenseCategories.join(', ')
      : 'Ăn uống, Đi chợ, Điện nước, Mua sắm, Di chuyển & Xăng, Nhà cửa, Khác';
    const cashbackCat = categories.find((c) => c.id === 'cat_income_cashback')?.name || 'Hoàn tiền thẻ';

    const cardInstruction = selectedCard
      ? `Thẻ đang dùng mặc định là "${selectedCard.name}" (4 số cuối ${selectedCard.last4Digits}). Nếu trên ảnh ghi rõ tên thẻ khác hoặc 4 số cuối thuộc danh sách [${cardListStr}] thì ưu tiên điền tên thẻ khớp trên ảnh, nếu không thấy ghi rõ tên thẻ thì điền "${selectedCard.name}".`
      : activeCards.length > 0
      ? `Nếu ảnh có hiển thị tên thẻ hoặc 4 số cuối khớp với danh sách [${cardListStr}], điền đúng tên thẻ đó (VD: "${activeCards[0].name}"). Nếu ảnh không ghi rõ tên thẻ thì để trống "".`
      : `Nếu ảnh có hiển thị tên thẻ (VD: HSBC, Techcombank, VIB, VPBank...), hãy ghi tên thẻ; nếu không rõ thì để trống "".`;

    return `Hãy đọc ảnh chụp màn hình sao kê thẻ tín dụng / lịch sử giao dịch thẻ / tin nhắn thông báo quẹt thẻ đính kèm và trích xuất TOÀN BỘ các giao dịch chi tiêu & hoàn tiền thành một mảng JSON thuần túy đặt bên trong codeblock markdown \`\`\`json ... \`\`\`. Chỉ trả về codeblock JSON này, không viết thêm bất kỳ lời chào hay giải thích nào khác.

Quy tắc trích xuất QUAN TRỌNG:
- BỎ QUA các dòng tổng hợp (Tổng dư nợ, Dư nợ đầu kỳ/cuối kỳ, Hạn mức khả dụng, Thanh toán tối thiểu).
- BỎ QUA các dòng thanh toán dư nợ thẻ từ chủ thẻ trả cho ngân hàng (VD: "PAYMENT THANK YOU", "THANH TOAN THE TIN DUNG", "TRA NO THE", "AUTO DEBIT PAYMENT"), vì đây không phải giao dịch quẹt thẻ mới.
- Với từng giao dịch hợp lệ:
1. "date": Ngày giao dịch theo định dạng "YYYY-MM-DD" (nếu ảnh chỉ ghi ngày tháng như 06/11 thì lấy năm hiện tại là ${currentYear}, ví dụ: "${currentYear}-11-06").
2. "amount": Số tiền nguyên dương bằng VND (VD: 250000, không dấu âm "-", không dấu chấm phẩy, không chữ "đ" hay "VND").
3. "type":
   - Giao dịch quẹt thẻ / mua sắm / thanh toán dịch vụ / phí thường niên -> "EXPENSE".
   - Giao dịch hoàn tiền (Cashback / Hoàn tiền / Refund) -> "INCOME".
4. "category":
   - Nếu "type" là "EXPENSE": BẮT BUỘC chọn 1 danh mục phù hợp nhất trong [${catListStr}]. Không rõ thì chọn "Khác".
   - Nếu "type" là "INCOME" (hoàn tiền thẻ): điền "${cashbackCat}".
5. "paymentMethod": Cố định là "CREDIT_CARD".
6. "cardName": ${cardInstruction}
7. "isCashback": true nếu là tiền hoàn/Cashback, false nếu là giao dịch chi tiêu.
8. "note": Tên cửa hàng / đơn vị chấp nhận thẻ / nội dung giao dịch.
9. "paidBy": "${activeMembersStr}" (mặc định "${currentRole}").

Định dạng mẫu bắt buộc:
\`\`\`json
[
  {
    "date": "${currentYear}-11-06",
    "amount": 345000,
    "type": "EXPENSE",
    "category": "Đi chợ",
    "paymentMethod": "CREDIT_CARD",
    "cardName": "${sampleCardName}",
    "isCashback": false,
    "note": "WINMART+ HO CHI MINH",
    "paidBy": "${currentRole}"
  },
  {
    "date": "${currentYear}-11-05",
    "amount": 120000,
    "type": "INCOME",
    "category": "${cashbackCat}",
    "paymentMethod": "CREDIT_CARD",
    "cardName": "${sampleCardName}",
    "isCashback": true,
    "note": "Hoan tien giao dich the tin dung",
    "paidBy": "${currentRole}"
  }
]
\`\`\``;
  }

  // 2. MỤC ĐÍCH: TRẢ NỢ VAY (CHUYÊN SÂU GỐC & LÃI)
  if (purpose === 'DEBT_PAYMENT') {
    return `Hãy đọc ảnh chụp màn hình lịch sử giao dịch ngân hàng / biên nhận chuyển tiền trả nợ đính kèm và trích xuất TOÀN BỘ các khoản trả nợ thành một mảng JSON thuần túy đặt bên trong codeblock markdown \`\`\`json ... \`\`\`. Chỉ trả về codeblock JSON này, không viết thêm bất kỳ lời chào hay giải thích nào khác.

Quy tắc trích xuất:
1. "date": Ngày giao dịch theo định dạng "YYYY-MM-DD" (nếu ảnh chỉ ghi ngày tháng như 06/11 thì lấy năm hiện tại là ${currentYear}, ví dụ: "${currentYear}-11-06").
2. "amount": Số tiền nguyên dương (VD: 10000000, không có dấu âm, không chứa chữ "VND").
3. "type": Cố định là "EXPENSE".
4. "category": Cố định là "Trả nợ ngân hàng".
5. "goalName": BẮT BUỘC chọn 1 tên khoản nợ phù hợp nhất trong danh sách các khoản nợ của gia đình sau: [${debtListStr}].
6. "debtPaymentType": 
   - Nếu nội dung chuyển khoản có từ khóa liên quan đến tiền lãi (ví dụ: "lãi", "lai", "lãi vay", "tiền lãi", "interest") -> điền "INTEREST".
   - Nếu là trả nợ gốc hoặc thanh toán định kỳ chung -> điền "PRINCIPAL".
7. "note": Nội dung chuyển khoản ngân hàng hoặc ghi chú giao dịch.
8. "paidBy": "${activeMembersStr}" (mặc định để "${currentRole}").

Định dạng mẫu bắt buộc:
\`\`\`json
[
  {
    "date": "${currentYear}-11-06",
    "amount": 10000000,
    "type": "EXPENSE",
    "category": "Trả nợ ngân hàng",
    "goalName": "${activeDebtTitles[0] || 'Vay ngân hàng mua nhà'}",
    "debtPaymentType": "PRINCIPAL",
    "note": "Tra no goc dinh ky ky 11",
    "paidBy": "${currentRole}"
  },
  {
    "date": "${currentYear}-11-06",
    "amount": 3200000,
    "type": "EXPENSE",
    "category": "Trả nợ ngân hàng",
    "goalName": "${activeDebtTitles[0] || 'Vay ngân hàng mua nhà'}",
    "debtPaymentType": "INTEREST",
    "note": "Tra tien lai vay thang 11",
    "paidBy": "${currentRole}"
  }
]
\`\`\``;
  }

  // 2. MỤC ĐÍCH: KHOẢN CHI TIÊU
  if (purpose === 'EXPENSE') {
    const catListStr = expenseCategories.length > 0 
      ? expenseCategories.join(', ')
      : 'Ăn uống, Đi chợ, Điện nước, Mua sắm, Di chuyển & Xăng, Nhà cửa, Trả nợ ngân hàng, Khác';

    const debtNotice = activeDebtTitles.length > 0
      ? `\nLưu ý đặc biệt cho khoản trả nợ: Nếu giao dịch là trả nợ cho một trong các khoản [${debtListStr}], hãy điền "category": "Trả nợ ngân hàng", kèm "goalName": "Tên khoản nợ" và "debtPaymentType": "PRINCIPAL" (nếu trả gốc) hoặc "INTEREST" (nếu trả lãi).`
      : '';

    const cardNotice = activeCards.length > 0
      ? `\n7. "paymentMethod": Nếu là giao dịch quẹt thẻ tín dụng (có nhắc đến thẻ tín dụng / POS / tên hoặc 4 số cuối thuộc [${cardListStr}]) -> ghi "CREDIT_CARD" và kèm "cardName": "Tên thẻ khớp nhất"${selectedCard ? ` (mặc định nếu không rõ tên thẻ khi quẹt thẻ thì dùng "${selectedCard.name}")` : ''}. Nếu là tiền mặt / chuyển khoản thường -> ghi "CASH".\n8. "isCardSettlement": true nếu giao dịch này là chuyển tiền từ tài khoản để thanh toán sao kê / trả dư nợ thẻ tín dụng (tránh đếm trùng), ngược lại bỏ qua hoặc false.`
      : `\n7. "isCardSettlement": true nếu giao dịch là trả tiền sao kê / thanh toán dư nợ thẻ tín dụng (tránh đếm trùng), ngược lại false.`;

    return `Hãy đọc ảnh chụp màn hình lịch sử giao dịch ngân hàng / hóa đơn / biên lai đính kèm và trích xuất TOÀN BỘ các khoản chi tiêu thành một mảng JSON thuần túy đặt bên trong codeblock markdown \`\`\`json ... \`\`\`. Chỉ trả về codeblock JSON này, không viết thêm bất kỳ lời chào hay giải thích nào khác.

Quy tắc trích xuất:
1. "date": Ngày giao dịch theo định dạng "YYYY-MM-DD" (nếu ảnh chỉ ghi ngày tháng như 06/11 thì lấy năm hiện tại là ${currentYear}, ví dụ: "${currentYear}-11-06").
2. "amount": Số tiền nguyên dương (VD: 50000, không có dấu âm "-", không có dấu chấm phẩy, không có chữ "đ" hay "VND").
3. "type": Cố định là "EXPENSE".
4. "category": BẮT BUỘC chọn 1 tên danh mục phù hợp nhất trong danh sách sau: [${catListStr}]. Nếu không chắc chắn hãy chọn "Khác".${debtNotice}
5. "note": Nội dung chuyển khoản, tên quán/cửa hàng hoặc người nhận tiền.
6. "paidBy": "${activeMembersStr}" (nếu ảnh không thể hiện rõ ai chi thì mặc định để "${currentRole}").${cardNotice}

Định dạng mẫu bắt buộc:
\`\`\`json
[
  {
    "date": "${currentYear}-11-06",
    "amount": 45000,
    "type": "EXPENSE",
    "category": "Ăn uống",
    "note": "Cà phê sáng Highlands",
    "paidBy": "${currentRole}",
    "paymentMethod": "CASH"
  }
]
\`\`\``;
  }

  // 3. MỤC ĐÍCH: KHOẢN THU NHẬP
  if (purpose === 'INCOME') {
    const catListStr = incomeCategories.length > 0 
      ? incomeCategories.join(', ')
      : 'Lương, Thưởng, Tiền lãi, Thu nhập phụ, Khác';

    return `Hãy đọc ảnh chụp màn hình lịch sử giao dịch ngân hàng / biên nhận tiền vào đính kèm và trích xuất TOÀN BỘ các khoản thu nhập thành một mảng JSON thuần túy đặt bên trong codeblock markdown \`\`\`json ... \`\`\`. Chỉ trả về codeblock JSON này, không viết thêm bất kỳ lời chào hay giải thích nào khác.

Quy tắc trích xuất:
1. "date": Ngày nhận tiền theo định dạng "YYYY-MM-DD" (nếu ảnh chỉ ghi ngày tháng thì lấy năm ${currentYear}).
2. "amount": Số tiền nguyên dương (VD: 15000000, không có dấu "+", không có chữ "VND").
3. "type": Cố định là "INCOME".
4. "category": BẮT BUỘC chọn 1 tên danh mục phù hợp nhất trong danh sách sau: [${catListStr}]. Nếu không rõ hãy chọn "Khác".
5. "note": Nội dung chuyển khoản hoặc tên đơn vị gửi tiền.
6. "paidBy": "${activeMembersStr}" (người nhận tiền, nếu không rõ để "${currentRole}").

Định dạng mẫu bắt buộc:
\`\`\`json
[
  {
    "date": "${currentYear}-11-05",
    "amount": 15000000,
    "type": "INCOME",
    "category": "Lương",
    "note": "Công ty thanh toán lương tháng 10",
    "paidBy": "${currentRole}"
  }
]
\`\`\``;
  }

  // 4. MỤC ĐÍCH: KHOẢN CHỜ THANH TOÁN (PENDING)
  if (purpose === 'PENDING') {
    const catListStr = expenseCategories.length > 0 
      ? expenseCategories.join(', ')
      : 'Điện nước, Nhà cửa, Mua sắm, Học phí, Khác';

    return `Hãy đọc ảnh chụp thông báo hóa đơn / tin nhắn nhắc nợ / khoản phải chi sắp tới đính kèm và trích xuất thành một mảng JSON các khoản CHỜ THANH TOÁN đặt bên trong codeblock markdown \`\`\`json ... \`\`\`. Chỉ trả về codeblock JSON này, không viết thêm bất kỳ lời chào hay giải thích nào khác.

Quy tắc trích xuất:
1. "title": Tên khoản cần trả (VD: "Tiền điện EVN T10", "Tiền nước", "Học phí mầm non", "Trả nợ ngân hàng").
2. "amount": Số tiền cần thanh toán (nguyên dương, VD: 1250000).
3. "dueDate": Hạn chót thanh toán theo định dạng "YYYY-MM-DD" (nếu có trên ảnh, nếu không có để trống "").
4. "category": BẮT BUỘC chọn 1 tên danh mục trong danh sách sau: [${catListStr}].
5. "note": Mã khách hàng hoặc thông tin hướng dẫn thanh toán nếu có.
6. "assignedTo": "${activeMembersStr}" (người dự kiến thanh toán, mặc định "${currentRole}").

Định dạng mẫu bắt buộc:
\`\`\`json
[
  {
    "title": "Tiền điện sinh hoạt",
    "amount": 850000,
    "dueDate": "${currentYear}-11-15",
    "category": "Điện nước",
    "note": "Mã KH: PE02000123456",
    "assignedTo": "${currentRole}"
  }
]
\`\`\``;
  }

  // 5. MẶC ĐỊNH: ALL (CẢ THU LẪN CHI)
  const allExpenseStr = expenseCategories.join(', ') || 'Ăn uống, Đi chợ, Điện nước, Mua sắm, Trả nợ ngân hàng, Khác';
  const allIncomeStr = incomeCategories.join(', ') || 'Lương, Thưởng, Khác';

  const debtNoticeAll = activeDebtTitles.length > 0
    ? `\nLưu ý đặc biệt cho khoản trả nợ: Nếu giao dịch là trả nợ cho các khoản [${debtListStr}], hãy điền "category": "Trả nợ ngân hàng", kèm "goalName": "Tên khoản nợ" và "debtPaymentType": "PRINCIPAL" (nếu trả gốc) hoặc "INTEREST" (nếu trả lãi).`
    : '';

  const cardNoticeAll = activeCards.length > 0
    ? `\n7. "paymentMethod": Nếu là giao dịch quẹt thẻ tín dụng (có nhắc đến thẻ tín dụng / POS / tên hoặc 4 số cuối thuộc [${cardListStr}]) -> ghi "CREDIT_CARD" và kèm "cardName": "Tên thẻ khớp nhất". Ngược lại ghi "CASH".\n8. "isCardSettlement": true nếu là giao dịch trả tiền sao kê / thanh toán dư nợ thẻ tín dụng (tránh đếm trùng), ngược lại false.`
    : `\n7. "isCardSettlement": true nếu là giao dịch trả tiền sao kê / thanh toán dư nợ thẻ tín dụng (tránh đếm trùng), ngược lại false.`;

  return `Hãy đọc ảnh chụp sao kê tài khoản ngân hàng / lịch sử biến động số dư đính kèm và trích xuất TOÀN BỘ các giao dịch (cả tiền vào và tiền ra) thành một mảng JSON thuần túy đặt bên trong codeblock markdown \`\`\`json ... \`\`\`. Chỉ trả về codeblock JSON này, không viết thêm bất kỳ lời giải thích nào khác.

Quy tắc trích xuất:
1. "date": Ngày giao dịch theo định dạng "YYYY-MM-DD" (nếu chỉ có ngày tháng thì lấy năm ${currentYear}).
2. "amount": Số tiền nguyên dương (VD: 150000).
3. "type": Nếu là tiền ra / trừ tiền / thanh toán thì ghi "EXPENSE". Nếu là tiền vào / cộng tiền / nhận chuyển khoản thì ghi "INCOME".
4. "category": 
   - Với khoản chi (EXPENSE), chọn 1 trong: [${allExpenseStr}].
   - Với khoản thu (INCOME), chọn 1 trong: [${allIncomeStr}].${debtNoticeAll}
5. "note": Nội dung chuyển khoản hoặc tên đơn vị giao dịch.
6. "paidBy": "${activeMembersStr}" (mặc định "${currentRole}").${cardNoticeAll}

Định dạng mẫu bắt buộc:
\`\`\`json
[
  {
    "date": "${currentYear}-11-06",
    "amount": 50000,
    "type": "EXPENSE",
    "category": "Ăn uống",
    "note": "Chuyển tiền ăn trưa",
    "paidBy": "${currentRole}",
    "paymentMethod": "CASH"
  },
  {
    "date": "${currentYear}-11-05",
    "amount": 5000000,
    "type": "INCOME",
    "category": "Lương",
    "note": "Nhận tiền tạm ứng dự án",
    "paidBy": "${currentRole}"
  }
]
\`\`\``;
}
