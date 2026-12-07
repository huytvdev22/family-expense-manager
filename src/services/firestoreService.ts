import {
  collection,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  runTransaction,
  writeBatch,
  increment,
  arrayUnion,
  query,
  where,
  orderBy,
  onSnapshot,
  deleteField,
  type Unsubscribe
} from 'firebase/firestore';
import { db } from './firebase';
import type { Household, Category, Transaction, MonthlySummary, Invitation, UserProfile, FinancialGoal, QuickTagItem, PendingExpense, CreditCard, SettlementBatch, SettlementBatchTxSnapshot } from '../types';
import { DEFAULT_CATEGORIES, DEFAULT_QUICK_TAGS, DEFAULT_INCOME_QUICK_TAGS, DEFAULT_CREDIT_CARDS } from './mockData';

/**
 * Loại bỏ tất cả các field có giá trị undefined trước khi ghi vào Firestore
 */
function cleanFirestorePayload<T extends Record<string, any>>(obj: T): Record<string, any> {
  const result: Record<string, any> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      result[key] = value;
    }
  }
  return result;
}

/**
 * TẠO HOẶC LẤY HỒ SƠ NGƯỜI DÙNG TỪ GOOGLE AUTH
 */
export async function getOrCreateUserProfile(user: { uid: string; email: string | null; displayName: string | null; photoURL: string | null }): Promise<UserProfile> {
  if (!db) throw new Error('Firestore chưa được khởi tạo');

  const userRef = doc(db, 'users', user.uid);
  const snap = await getDoc(userRef);

  if (snap.exists()) {
    return snap.data() as UserProfile;
  }

  // Tạo mới profile nếu lần đầu đăng nhập
  const newProfile: Record<string, any> = {
    uid: user.uid,
    email: user.email || '',
    displayName: user.displayName || 'Thành viên',
    householdIds: [],
    activeHouseholdId: '',
    createdAt: new Date().toISOString(),
    updatedAt: Date.now()
  };
  if (user.photoURL) {
    newProfile.photoURL = user.photoURL;
  }

  await setDoc(userRef, cleanFirestorePayload(newProfile));
  return newProfile as UserProfile;
}

/**
 * KHỞI TẠO TỔ ẤM MỚI (Tự động sinh 4 danh mục mặc định)
 */
export async function createHousehold(name: string, monthlyBudget: number, user: UserProfile): Promise<Household> {
  if (!db) throw new Error('Firestore chưa được khởi tạo');

  const householdRef = doc(collection(db, 'households'));
  const householdId = householdRef.id;

  const newHousehold: Household = {
    id: householdId,
    name: name.trim() || 'Tổ Ấm Nhỏ',
    ownerUid: user.uid,
    members: [user.uid],
    memberNames: {
      [user.uid]: user.displayName || 'Chồng/Vợ'
    },
    memberEmails: {
      [user.uid]: user.email
    },
    memberPhotos: user.photoURL ? { [user.uid]: user.photoURL } : {},
    memberRoles: user.role ? { [user.uid]: user.role } : { [user.uid]: 'Chồng' },
    currency: 'VND',
    monthlyBudget: monthlyBudget || 30000000,
    createdAt: new Date().toISOString(),
    updatedAt: Date.now()
  };

  await setDoc(householdRef, cleanFirestorePayload(newHousehold));

  // Sinh 4 danh mục chuẩn
  const catCol = collection(db, `households/${householdId}/categories`);
  for (const cat of DEFAULT_CATEGORIES) {
    await setDoc(doc(catCol, cat.id), cleanFirestorePayload(cat));
  }

  // Cập nhật profile người dùng trỏ tới tổ ấm mới
  const userRef = doc(db, 'users', user.uid);
  await updateDoc(userRef, {
    householdIds: arrayUnion(householdId),
    activeHouseholdId: householdId,
    updatedAt: Date.now()
  });

  return newHousehold;
}

/**
 * LẤY THÔNG TIN HỘ GIA ĐÌNH THEO ID
 */
export async function getHousehold(householdId: string): Promise<Household | null> {
  if (!db) throw new Error('Firestore chưa được khởi tạo');

  const householdRef = doc(db, 'households', householdId);
  const snap = await getDoc(householdRef);

  if (!snap.exists()) {
    return null;
  }

  return snap.data() as Household;
}

/**
 * LẤY TẤT CẢ CÁC TỔ ẤM MÀ NGƯỜI DÙNG THUỘC VỀ
 */
export async function getUserHouseholds(householdIds: string[]): Promise<Household[]> {
  if (!db || !householdIds || householdIds.length === 0) return [];
  const results: Household[] = [];
  for (const id of householdIds) {
    if (!id) continue;
    try {
      const h = await getHousehold(id);
      if (h) results.push(h);
    } catch (err) {
      console.warn(`Không thể tải thông tin tổ ấm ${id}:`, err);
    }
  }
  return results;
}

/**
 * THÊM GIAO DỊCH NGUYÊN TỬ (ATOMIC TRANSACTION)
 * Cập nhật đồng thời bản ghi giao dịch và bảng tổng hợp tháng theo DATABASE_DESIGN.md
 */
export async function addTransactionWithSummary(
  householdId: string,
  txData: Omit<Transaction, 'id' | 'createdAt' | 'timestamp'>
): Promise<string> {
  if (!db) throw new Error('Firestore chưa được khởi tạo');

  const yearMonth = txData.date.substring(0, 7); // "YYYY-MM"
  const summaryRef = doc(db, `households/${householdId}/monthly_summaries/${yearMonth}`);
  const txCol = collection(db, `households/${householdId}/transactions`);
  const newTxRef = doc(txCol);

  const timestamp = Date.now();
  const createdAt = new Date().toISOString();

  await runTransaction(db, async (transaction) => {
    // 1. Ghi bản ghi giao dịch
    const rawTx = {
      ...txData,
      id: newTxRef.id,
      timestamp,
      createdAt
    };

    transaction.set(newTxRef, cleanFirestorePayload(rawTx));

    // 2. Cập nhật cộng dồn số liệu tháng nguyên tử
    const isExpense = txData.type === 'EXPENSE';
    const amount = txData.amount;

    transaction.set(summaryRef, {
      yearMonth,
      totalExpense: isExpense ? increment(amount) : increment(0),
      totalIncome: !isExpense ? increment(amount) : increment(0),
      [`byCategory.${txData.categoryId}`]: isExpense ? increment(amount) : increment(0),
      [`byMember.${txData.paidBy}`]: isExpense ? increment(amount) : increment(0),
      transactionCount: increment(1),
      updatedAt: Date.now()
    }, { merge: true });
  });

  return newTxRef.id;
}

/**
 * XÓA GIAO DỊCH NGUYÊN TỬ (Giảm trừ số liệu tổng hợp tháng)
 */
export async function deleteTransactionWithSummary(
  householdId: string,
  tx: Transaction
): Promise<void> {
  if (!db) throw new Error('Firestore chưa được khởi tạo');

  const yearMonth = tx.date.substring(0, 7);
  const summaryRef = doc(db, `households/${householdId}/monthly_summaries/${yearMonth}`);
  const txRef = doc(db, `households/${householdId}/transactions/${tx.id}`);

  await runTransaction(db, async (transaction) => {
    transaction.delete(txRef);

    const isExpense = tx.type === 'EXPENSE';
    const amount = tx.amount;

    transaction.set(summaryRef, {
      yearMonth,
      totalExpense: isExpense ? increment(-amount) : increment(0),
      totalIncome: !isExpense ? increment(-amount) : increment(0),
      [`byCategory.${tx.categoryId}`]: isExpense ? increment(-amount) : increment(0),
      [`byMember.${tx.paidBy}`]: isExpense ? increment(-amount) : increment(0),
      transactionCount: increment(-1),
      updatedAt: Date.now()
    }, { merge: true });
  });
}

/**
 * CẬP NHẬT GIAO DỊCH NGUYÊN TỬ (Điều chỉnh số liệu tổng hợp tháng)
 */
export async function updateTransactionWithSummary(
  householdId: string,
  oldTx: Transaction,
  updatedTx: Transaction
): Promise<void> {
  if (!db) throw new Error('Firestore chưa được khởi tạo');
  const firestore = db;

  const oldYearMonth = oldTx.date.substring(0, 7);
  const newYearMonth = updatedTx.date.substring(0, 7);
  const txRef = doc(firestore, `households/${householdId}/transactions/${oldTx.id}`);

  const oldIsExpense = oldTx.type === 'EXPENSE';
  const newIsExpense = updatedTx.type === 'EXPENSE';

  await runTransaction(firestore, async (transaction) => {
    // 1. Cập nhật bản ghi giao dịch
    const updatePayload: Record<string, any> = {
      ...updatedTx,
      updatedAt: Date.now()
    };

    // Nếu trước đó có liên kết mục tiêu nhưng bản mới đã gỡ, dùng deleteField() để xóa trường
    if (oldTx.goalId && !updatedTx.goalId) {
      updatePayload.goalId = deleteField();
      updatePayload.goalName = deleteField();
      updatePayload.debtPaymentType = deleteField();
    } else if (oldTx.debtPaymentType && !updatedTx.debtPaymentType) {
      updatePayload.debtPaymentType = deleteField();
    }

    // Nếu trước đó có liên kết thẻ tín dụng nhưng bản mới đã chuyển sang tiền mặt, dùng deleteField()
    if (oldTx.cardId && !updatedTx.cardId) {
      updatePayload.cardId = deleteField();
      updatePayload.cardName = deleteField();
      updatePayload.isSettled = deleteField();
      updatePayload.settledAt = deleteField();
      updatePayload.settledBy = deleteField();
      updatePayload.settlementBatchId = deleteField();
      updatePayload.isCashback = deleteField();
      updatePayload.applyToCardBalance = deleteField();
    } else {
      if (oldTx.isSettled && !updatedTx.isSettled) {
        updatePayload.settledAt = deleteField();
        updatePayload.settledBy = deleteField();
        updatePayload.settlementBatchId = deleteField();
      }
      if (oldTx.isCashback && !updatedTx.isCashback) {
        updatePayload.isCashback = deleteField();
        updatePayload.applyToCardBalance = deleteField();
      }
    }

    transaction.set(txRef, cleanFirestorePayload(updatePayload), { merge: true });

    // 2. Điều chỉnh số liệu tháng
    if (oldYearMonth === newYearMonth) {
      // Trường hợp cùng tháng: tính chênh lệch trực tiếp
      const summaryRef = doc(firestore, `households/${householdId}/monthly_summaries/${newYearMonth}`);
      const updates: Record<string, any> = {
        yearMonth: newYearMonth,
        updatedAt: Date.now()
      };

      // Khoản chi cũ & mới
      const oldExpenseAmount = oldIsExpense ? oldTx.amount : 0;
      const newExpenseAmount = newIsExpense ? updatedTx.amount : 0;
      const expenseDelta = newExpenseAmount - oldExpenseAmount;
      if (expenseDelta !== 0) {
        updates.totalExpense = increment(expenseDelta);
      }

      // Khoản thu cũ & mới
      const oldIncomeAmount = !oldIsExpense ? oldTx.amount : 0;
      const newIncomeAmount = !newIsExpense ? updatedTx.amount : 0;
      const incomeDelta = newIncomeAmount - oldIncomeAmount;
      if (incomeDelta !== 0) {
        updates.totalIncome = increment(incomeDelta);
      }

      // Theo danh mục (chỉ tính với EXPENSE)
      if (oldIsExpense && newIsExpense) {
        if (oldTx.categoryId === updatedTx.categoryId) {
          if (expenseDelta !== 0) {
            updates[`byCategory.${updatedTx.categoryId}`] = increment(expenseDelta);
          }
        } else {
          updates[`byCategory.${oldTx.categoryId}`] = increment(-oldTx.amount);
          updates[`byCategory.${updatedTx.categoryId}`] = increment(updatedTx.amount);
        }
      } else if (oldIsExpense && !newIsExpense) {
        // Đổi từ chi tiêu sang thu nhập
        updates[`byCategory.${oldTx.categoryId}`] = increment(-oldTx.amount);
      } else if (!oldIsExpense && newIsExpense) {
        // Đổi từ thu nhập sang chi tiêu
        updates[`byCategory.${updatedTx.categoryId}`] = increment(updatedTx.amount);
      }

      // Theo thành viên (chỉ tính với EXPENSE)
      if (oldIsExpense && newIsExpense) {
        if (oldTx.paidBy === updatedTx.paidBy) {
          if (expenseDelta !== 0) {
            updates[`byMember.${updatedTx.paidBy}`] = increment(expenseDelta);
          }
        } else {
          updates[`byMember.${oldTx.paidBy}`] = increment(-oldTx.amount);
          updates[`byMember.${updatedTx.paidBy}`] = increment(updatedTx.amount);
        }
      } else if (oldIsExpense && !newIsExpense) {
        updates[`byMember.${oldTx.paidBy}`] = increment(-oldTx.amount);
      } else if (!oldIsExpense && newIsExpense) {
        updates[`byMember.${updatedTx.paidBy}`] = increment(updatedTx.amount);
      }

      transaction.set(summaryRef, updates, { merge: true });
    } else {
      // Trường hợp khác tháng: trừ khỏi tháng cũ và cộng vào tháng mới
      const oldSummaryRef = doc(firestore, `households/${householdId}/monthly_summaries/${oldYearMonth}`);
      const newSummaryRef = doc(firestore, `households/${householdId}/monthly_summaries/${newYearMonth}`);

      // Giảm trừ tháng cũ
      transaction.set(oldSummaryRef, {
        yearMonth: oldYearMonth,
        totalExpense: oldIsExpense ? increment(-oldTx.amount) : increment(0),
        totalIncome: !oldIsExpense ? increment(-oldTx.amount) : increment(0),
        [`byCategory.${oldTx.categoryId}`]: oldIsExpense ? increment(-oldTx.amount) : increment(0),
        [`byMember.${oldTx.paidBy}`]: oldIsExpense ? increment(-oldTx.amount) : increment(0),
        transactionCount: increment(-1),
        updatedAt: Date.now()
      }, { merge: true });

      // Cộng vào tháng mới
      transaction.set(newSummaryRef, {
        yearMonth: newYearMonth,
        totalExpense: newIsExpense ? increment(updatedTx.amount) : increment(0),
        totalIncome: !newIsExpense ? increment(updatedTx.amount) : increment(0),
        [`byCategory.${updatedTx.categoryId}`]: newIsExpense ? increment(updatedTx.amount) : increment(0),
        [`byMember.${updatedTx.paidBy}`]: newIsExpense ? increment(updatedTx.amount) : increment(0),
        transactionCount: increment(1),
        updatedAt: Date.now()
      }, { merge: true });
    }
  });
}

/**
 * LẮNG NGHE REALTIME DANH MỤC CỦA TỔ ẤM
 */
export function subscribeCategories(
  householdId: string,
  onData: (categories: Category[]) => void
): Unsubscribe {
  if (!db) return () => {};

  const q = query(
    collection(db, `households/${householdId}/categories`),
    orderBy('order', 'asc')
  );

  return onSnapshot(q, (snapshot) => {
    const list: Category[] = [];
    snapshot.forEach((docSnap) => {
      list.push({ id: docSnap.id, ...docSnap.data() } as Category);
    });
    onData(list);
  }, (err) => {
    console.warn('Lỗi subscribeCategories:', err);
  });
}

/**
 * LƯU DANH MỤC MỚI VÀO TỔ ẤM
 */
export async function saveCategory(
  householdId: string,
  category: Category
): Promise<void> {
  if (!db) throw new Error('Firestore chưa được khởi tạo');

  const catRef = doc(db, `households/${householdId}/categories/${category.id}`);
  await setDoc(catRef, cleanFirestorePayload(category));
}

/**
 * CẬP NHẬT THÔNG TIN DANH MỤC (Tên, màu sắc, hạn mức...)
 */
export async function updateCategory(
  householdId: string,
  categoryId: string,
  updates: Partial<Category>
): Promise<void> {
  if (!db) throw new Error('Firestore chưa được khởi tạo');

  const catRef = doc(db, `households/${householdId}/categories/${categoryId}`);
  const payload: Record<string, any> = {
    ...updates,
    updatedAt: Date.now()
  };
  if ('monthlyLimit' in updates && updates.monthlyLimit === undefined) {
    payload.monthlyLimit = deleteField();
  }
  await updateDoc(catRef, cleanFirestorePayload(payload));
}

/**
 * ẨN / LƯU TRỮ DANH MỤC (Soft Delete để bảo vệ lịch sử)
 */
export async function archiveCategory(
  householdId: string,
  categoryId: string
): Promise<void> {
  if (!db) throw new Error('Firestore chưa được khởi tạo');

  const catRef = doc(db, `households/${householdId}/categories/${categoryId}`);
  await updateDoc(catRef, {
    isArchived: true,
    updatedAt: Date.now()
  });
}

/**
 * KHÔI PHỤC DANH MỤC ĐÃ ẨN
 */
export async function unarchiveCategory(
  householdId: string,
  categoryId: string
): Promise<void> {
  if (!db) throw new Error('Firestore chưa được khởi tạo');

  const catRef = doc(db, `households/${householdId}/categories/${categoryId}`);
  await updateDoc(catRef, {
    isArchived: false,
    updatedAt: Date.now()
  });
}

/**
 * XÓA VĨNH VIỄN DANH MỤC (Hard Delete - áp dụng khi danh mục chưa phát sinh giao dịch)
 */
export async function deleteCategoryPermanently(
  householdId: string,
  categoryId: string
): Promise<void> {
  if (!db) throw new Error('Firestore chưa được khởi tạo');

  const catRef = doc(db, `households/${householdId}/categories/${categoryId}`);
  await deleteDoc(catRef);
}

/**
 * LẮNG NGHE REALTIME GIAO DỊCH THEO THÁNG
 */
export function subscribeTransactions(
  householdId: string,
  yearMonth: string,
  onData: (transactions: Transaction[]) => void
): Unsubscribe {
  if (!db) return () => {};

  const startDate = `${yearMonth}-01`;
  const endDate = `${yearMonth}-31`;

  const q = query(
    collection(db, `households/${householdId}/transactions`),
    where('date', '>=', startDate),
    where('date', '<=', endDate),
    orderBy('date', 'desc'),
    orderBy('timestamp', 'desc')
  );

  return onSnapshot(q, (snapshot) => {
    const list: Transaction[] = [];
    snapshot.forEach((docSnap) => {
      list.push({ id: docSnap.id, ...docSnap.data() } as Transaction);
    });
    onData(list);
  }, (err) => {
    console.warn('Lỗi subscribeTransactions:', err);
  });
}

/**
 * LẮNG NGHE REALTIME TỔNG KẾT THÁNG
 */
export function subscribeMonthlySummary(
  householdId: string,
  yearMonth: string,
  onData: (summary: MonthlySummary | null) => void
): Unsubscribe {
  if (!db) return () => {};

  const summaryRef = doc(db, `households/${householdId}/monthly_summaries/${yearMonth}`);
  return onSnapshot(summaryRef, (snap) => {
    if (snap.exists()) {
      onData(snap.data() as MonthlySummary);
    } else {
      onData(null);
    }
  }, (err) => {
    console.warn('Lỗi subscribeMonthlySummary:', err);
  });
}

/**
 * TẠO MÃ MỜI THÀNH VIÊN (Có hạn 48 giờ)
 */
export async function createInvitation(
  householdId: string,
  householdName: string,
  user: UserProfile,
  role: 'MEMBER' | 'ADMIN' = 'MEMBER'
): Promise<string> {
  if (!db) throw new Error('Firestore chưa được khởi tạo');

  // Kiểm tra số lượng thành viên hiện tại của tổ ấm (tối đa 2 người: Vợ & Chồng)
  const householdSnap = await getDoc(doc(db, 'households', householdId));
  if (householdSnap.exists()) {
    const data = householdSnap.data() as Household;
    if (data.members && data.members.length >= 2) {
      throw new Error('Tổ ấm đã đủ 2 thành viên đồng hành (Vợ & Chồng), không thể tạo thêm mã mời.');
    }
  }

  // Sinh mã ngắn ngẫu nhiên 6 ký tự (Ví dụ: TOAM-8868)
  const randNum = Math.floor(1000 + Math.random() * 9000);
  const inviteCode = `TOAM-${randNum}`;
  const expiresAt = Date.now() + 48 * 60 * 60 * 1000; // 48 giờ

  const inviteDoc: Invitation = {
    inviteCode,
    householdId,
    householdName,
    createdBy: user.uid,
    createdByName: user.displayName || 'Người trong nhà',
    role,
    expiresAt,
    usedBy: null,
    usedByEmail: null,
    status: 'PENDING',
    createdAt: new Date().toISOString()
  };

  await setDoc(doc(db, 'invitations', inviteCode), inviteDoc);
  return inviteCode;
}

/**
 * ĐỌC THÔNG TIN MÃ MỜI (Dành cho người nhận xem trước thông tin tổ ấm và người mời)
 */
export async function getInvitation(inviteCode: string): Promise<Invitation | null> {
  if (!db) return null;
  try {
    const snap = await getDoc(doc(db, 'invitations', inviteCode));
    if (!snap.exists()) return null;
    return snap.data() as Invitation;
  } catch (err) {
    console.error('Lỗi khi đọc thông tin mã mời:', err);
    return null;
  }
}

/**
 * CHẤP NHẬN MÃ MỜI GIA NHẬP TỔ ẤM (Atomic Transaction)
 */
export async function acceptInvitation(
  inviteCode: string,
  user: UserProfile
): Promise<string> {
  if (!db) throw new Error('Firestore chưa được khởi tạo');
  const firestore = db;

  const inviteRef = doc(firestore, 'invitations', inviteCode);

  return await runTransaction(firestore, async (transaction) => {
    const inviteSnap = await transaction.get(inviteRef);
    if (!inviteSnap.exists()) throw new Error('Mã mời không tồn tại hoặc đã bị xóa');

    const invite = inviteSnap.data() as Invitation;
    if (invite.status !== 'PENDING' || invite.expiresAt < Date.now()) {
      throw new Error('Mã mời đã hết hạn hoặc đã được sử dụng');
    }

    if (invite.createdBy === user.uid) {
      throw new Error('Đây là mã mời do chính bạn tạo ra. Hãy gửi liên kết này cho bạn đời của bạn nhé!');
    }

    const householdRef = doc(firestore, 'households', invite.householdId);
    const userRef = doc(firestore, 'users', user.uid);

    // 1. Đổi trạng thái mã mời
    transaction.update(inviteRef, {
      status: 'ACCEPTED',
      usedBy: user.uid,
      usedByEmail: user.email
    });

    // 2. Thêm người dùng vào danh sách thành viên hộ gia đình
    const householdUpdates: Record<string, any> = {
      members: arrayUnion(user.uid),
      [`memberNames.${user.uid}`]: user.displayName || 'Vợ/Chồng',
      [`memberEmails.${user.uid}`]: user.email,
      updatedAt: Date.now()
    };
    if (user.photoURL) {
      householdUpdates[`memberPhotos.${user.uid}`] = user.photoURL;
    }
    if (user.role) {
      householdUpdates[`memberRoles.${user.uid}`] = user.role;
    }
    transaction.update(householdRef, householdUpdates);

    // 3. Cập nhật hồ sơ người dùng
    transaction.set(userRef, {
      householdIds: arrayUnion(invite.householdId),
      activeHouseholdId: invite.householdId,
      updatedAt: Date.now()
    }, { merge: true });

    return invite.householdId;
  });
}

/**
 * THIẾT LẬP VAI TRÒ THÀNH VIÊN TRONG TỔ ẤM ("Chồng" hoặc "Vợ")
 */
export async function setMemberRole(
  householdId: string,
  uid: string,
  role: 'Chồng' | 'Vợ'
): Promise<void> {
  if (!db) throw new Error('Firestore chưa được khởi tạo');

  const householdRef = doc(db, 'households', householdId);
  const userRef = doc(db, 'users', uid);

  await updateDoc(householdRef, {
    [`memberRoles.${uid}`]: role,
    updatedAt: Date.now()
  });

  await updateDoc(userRef, {
    role,
    updatedAt: Date.now()
  }).catch((e) => console.warn('Lỗi lưu role user:', e));
}

/**
 * ĐỒNG BỘ AVATAR CỦA THÀNH VIÊN VÀO TỔ ẤM
 */
export async function syncMemberPhoto(
  householdId: string,
  uid: string,
  photoURL: string
): Promise<void> {
  if (!db || !photoURL) return;

  const householdRef = doc(db, 'households', householdId);
  await updateDoc(householdRef, {
    [`memberPhotos.${uid}`]: photoURL,
    updatedAt: Date.now()
  }).catch((e) => console.warn('Lỗi đồng bộ avatar tổ ấm:', e));
}

/**
 * CẬP NHẬT HOẶC ĐỒNG BỘ EMAIL THÀNH VIÊN VÀO TỔ ẤM
 */
export async function updateMemberEmail(
  householdId: string,
  uid: string,
  email: string
): Promise<void> {
  if (!db || !householdId || !uid) return;

  const householdRef = doc(db, 'households', householdId);
  await updateDoc(householdRef, {
    [`memberEmails.${uid}`]: email.trim().toLowerCase(),
    updatedAt: Date.now()
  }).catch((e) => console.warn('Lỗi cập nhật email thành viên tổ ấm:', e));
}

/**
 * CẬP NHẬT TÊN TỔ ẤM
 */
export async function updateHouseholdName(
  householdId: string,
  name: string
): Promise<void> {
  if (!db || !householdId || !name.trim()) return;

  const householdRef = doc(db, 'households', householdId);
  await updateDoc(householdRef, {
    name: name.trim(),
    updatedAt: Date.now()
  }).catch((e) => console.warn('Lỗi cập nhật tên tổ ấm:', e));
}

/**
 * CẬP NHẬT HẠN MỨC NGÂN SÁCH THÁNG CỦA TỔ ẤM
 */
export async function updateHouseholdBudget(
  householdId: string,
  monthlyBudget: number
): Promise<void> {
  if (!db || !householdId || isNaN(monthlyBudget) || monthlyBudget < 0) return;

  const householdRef = doc(db, 'households', householdId);
  await updateDoc(householdRef, {
    monthlyBudget,
    updatedAt: Date.now()
  });
}

/**
 * TỰ ĐỘNG BÙ DANH MỤC MẶC ĐỊNH BỊ THIẾU VÀO TỔ ẤM (SELF-HEALING)
 * Đảm bảo các tổ ấm tạo từ trước tự động nhận đủ các danh mục Thu Nhập & Chi Tiêu chuẩn
 */
export async function seedMissingCategories(
  householdId: string,
  existingCategories: Category[]
): Promise<Category[]> {
  if (!db || !householdId) return [];

  const existingIds = new Set(existingCategories.map((c) => c.id));
  const missingCategories = DEFAULT_CATEGORIES.filter((cat) => !existingIds.has(cat.id));

  if (missingCategories.length === 0) {
    return [];
  }

  console.log(`Đang tự động bổ sung ${missingCategories.length} danh mục mặc định vào tổ ấm ${householdId}...`);
  const catCol = collection(db, `households/${householdId}/categories`);

  const writePromises = missingCategories.map((cat) => setDoc(doc(catCol, cat.id), cleanFirestorePayload(cat)));
  await Promise.allSettled(writePromises);

  return missingCategories;
}

/**
 * KHÔI PHỤC DANH MỤC MẪU CHO TỔ ẤM
 */
export async function restoreDefaultCategories(
  householdId: string,
  type?: 'EXPENSE' | 'INCOME'
): Promise<void> {
  if (!db || !householdId) return;

  const targets = type 
    ? DEFAULT_CATEGORIES.filter(c => (c.type || 'EXPENSE') === type)
    : DEFAULT_CATEGORIES;

  const catCol = collection(db, `households/${householdId}/categories`);
  const promises = targets.map(cat => setDoc(doc(catCol, cat.id), cleanFirestorePayload({ ...cat, isArchived: false })));
  await Promise.allSettled(promises);
}

/**
 * LẮNG NGHE REALTIME DANH SÁCH MỤC TIÊU TỰ DO TÀI CHÍNH CỦA TỔ ẤM
 */
export function subscribeFinancialGoals(
  householdId: string,
  onData: (goals: FinancialGoal[]) => void
): Unsubscribe {
  if (!db) return () => {};

  const q = query(
    collection(db, `households/${householdId}/financial_goals`),
    orderBy('createdAt', 'desc')
  );

  return onSnapshot(q, (snapshot) => {
    const list: FinancialGoal[] = [];
    snapshot.forEach((docSnap) => {
      list.push({ id: docSnap.id, ...docSnap.data() } as FinancialGoal);
    });
    onData(list);
  }, (err) => {
    console.warn('Lỗi subscribeFinancialGoals:', err);
  });
}

/**
 * LƯU HOẶC CẬP NHẬT MỤC TIÊU TỰ DO TÀI CHÍNH
 */
export async function saveFinancialGoal(
  householdId: string,
  goal: FinancialGoal
): Promise<void> {
  if (!db || !householdId) return;

  const goalRef = doc(db, `households/${householdId}/financial_goals`, goal.id);
  await setDoc(goalRef, cleanFirestorePayload({
    ...goal,
    updatedAt: Date.now()
  }));
}

/**
 * XÓA MỤC TIÊU TỰ DO TÀI CHÍNH
 */
export async function deleteFinancialGoal(
  householdId: string,
  goalId: string
): Promise<void> {
  if (!db || !householdId || !goalId) return;

  const goalRef = doc(db, `households/${householdId}/financial_goals`, goalId);
  await deleteDoc(goalRef);
}

/**
 * CẬP NHẬT TIẾN ĐỘ MỤC TIÊU KHI CÓ GIAO DỊCH (ATOMIC TRANSACTION)
 * - Đối với nợ (DEBT_PAYOFF): Dư nợ giảm dần về 0
 * - Đối với tích lũy (SAVINGS): Tiền tích lũy tăng dần tới đích
 */
export async function updateGoalProgress(
  householdId: string,
  goalId: string,
  amountDelta: number,
  type: 'DEBT_PAYOFF' | 'SAVINGS'
): Promise<void> {
  if (!db || !householdId || !goalId || amountDelta === 0) return;

  const goalRef = doc(db, `households/${householdId}/financial_goals`, goalId);

  await runTransaction(db, async (transaction) => {
    const snap = await transaction.get(goalRef);
    if (!snap.exists()) return;

    const data = snap.data() as FinancialGoal;
    let newAmount = data.currentAmount;
    let newStatus = data.status;

    if (type === 'DEBT_PAYOFF') {
      newAmount = Math.max(0, data.currentAmount - amountDelta);
      if (newAmount === 0) {
        newStatus = 'COMPLETED';
      } else if (newStatus === 'COMPLETED') {
        newStatus = 'ACTIVE';
      }
    } else {
      newAmount = Math.max(0, data.currentAmount + amountDelta);
      if (data.targetAmount > 0 && newAmount >= data.targetAmount) {
        newStatus = 'COMPLETED';
      } else if (newStatus === 'COMPLETED') {
        newStatus = 'ACTIVE';
      }
    }

    transaction.update(goalRef, {
      currentAmount: newAmount,
      status: newStatus,
      updatedAt: Date.now()
    });
  }).catch((err) => {
    console.warn('Lỗi cập nhật tiến độ mục tiêu tài chính:', err);
  });
}

/**
 * LẮNG NGHE REALTIME DANH SÁCH QUICK TAGS (GỢI Ý 1-CHẠM) CỦA TỔ ẤM
 */
export function subscribeQuickTags(
  householdId: string,
  onData: (tags: QuickTagItem[]) => void
): Unsubscribe {
  if (!db) return () => {};

  const q = query(
    collection(db, `households/${householdId}/quick_tags`),
    orderBy('order', 'asc')
  );

  return onSnapshot(q, (snapshot) => {
    const list: QuickTagItem[] = [];
    snapshot.forEach((docSnap) => {
      list.push({ id: docSnap.id, ...docSnap.data() } as QuickTagItem);
    });
    onData(list);
  }, (err) => {
    console.warn('Lỗi subscribeQuickTags:', err);
  });
}

/**
 * TẠO QUICK TAG MỚI
 */
export async function createQuickTag(
  householdId: string,
  tag: Omit<QuickTagItem, 'id' | 'createdAt'>
): Promise<QuickTagItem> {
  if (!db) throw new Error('Firestore chưa được khởi tạo');

  const tagCol = collection(db, `households/${householdId}/quick_tags`);
  const tagRef = doc(tagCol);
  const now = new Date().toISOString();

  const newTag: QuickTagItem = {
    ...tag,
    id: tagRef.id,
    createdAt: now
  };

  const payload = cleanFirestorePayload(newTag);
  await setDoc(tagRef, payload);
  return newTag;
}

/**
 * CẬP NHẬT QUICK TAG
 */
export async function updateQuickTag(
  householdId: string,
  tagId: string,
  updates: Partial<QuickTagItem>
): Promise<void> {
  if (!db) throw new Error('Firestore chưa được khởi tạo');

  const tagRef = doc(db, `households/${householdId}/quick_tags`, tagId);
  const payload = cleanFirestorePayload(updates);
  await updateDoc(tagRef, payload);
}

/**
 * XÓA QUICK TAG
 */
export async function deleteQuickTag(
  householdId: string,
  tagId: string
): Promise<void> {
  if (!db) throw new Error('Firestore chưa được khởi tạo');

  const tagRef = doc(db, `households/${householdId}/quick_tags`, tagId);
  await deleteDoc(tagRef);
}

/**
 * TỰ ĐỘNG BÙ DANH SÁCH QUICK TAGS MẪU BAN ĐẦU NẾU TỔ ẤM CHƯA CÓ
 */
export async function seedMissingQuickTags(
  householdId: string,
  existingTags: QuickTagItem[]
): Promise<QuickTagItem[]> {
  if (!db || !householdId) return [];

  // Nếu tổ ấm đã có ít nhất 1 quick tag thì không tự động ghi đè để tôn trọng người dùng
  if (existingTags.length > 0) return existingTags;

  const tagCol = collection(db, `households/${householdId}/quick_tags`);
  const initialTags = [
    ...DEFAULT_QUICK_TAGS.map((t, idx) => ({ ...t, type: 'EXPENSE' as const, order: idx + 1 })),
    ...DEFAULT_INCOME_QUICK_TAGS.map((t, idx) => ({ ...t, type: 'INCOME' as const, order: idx + 1 }))
  ];

  const writePromises = initialTags.map((tag) => setDoc(doc(tagCol, tag.id), cleanFirestorePayload(tag)));
  await Promise.allSettled(writePromises);
  return initialTags;
}

/**
 * LẮNG NGHE REALTIME DANH SÁCH KHOẢN CHỜ THANH TOÁN CỦA TỔ ẤM
 */
export function subscribePendingExpenses(
  householdId: string,
  onData: (items: PendingExpense[]) => void
): Unsubscribe {
  if (!db) return () => {};

  const colRef = collection(db, `households/${householdId}/pending_expenses`);

  return onSnapshot(
    colRef,
    (snapshot) => {
      const list: PendingExpense[] = [];
      snapshot.forEach((docSnap) => {
        list.push({ id: docSnap.id, ...docSnap.data() } as PendingExpense);
      });
      onData(list);
    },
    (err) => {
      console.warn('Lỗi subscribePendingExpenses:', err);
      // Fallback về mảng rỗng để không bị kẹt mock data khi gặp lỗi mạng / permissions
      onData([]);
    }
  );
}

/**
 * TẠO KHOẢN CHỜ MỚI
 */
export async function addPendingExpense(
  householdId: string,
  item: Omit<PendingExpense, 'id' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  if (!db) throw new Error('Firestore chưa được khởi tạo');

  const colRef = collection(db, `households/${householdId}/pending_expenses`);
  const newRef = doc(colRef);
  const now = new Date().toISOString();

  const newPending: PendingExpense = {
    ...item,
    id: newRef.id,
    createdAt: now,
    updatedAt: Date.now()
  };

  await setDoc(newRef, cleanFirestorePayload(newPending));
  return newRef.id;
}

/**
 * CẬP NHẬT KHOẢN CHỜ
 */
export async function updatePendingExpense(
  householdId: string,
  id: string,
  updates: Partial<PendingExpense>
): Promise<void> {
  if (!db) throw new Error('Firestore chưa được khởi tạo');

  const itemRef = doc(db, `households/${householdId}/pending_expenses`, id);
  const payload: Record<string, any> = {
    ...updates,
    updatedAt: Date.now()
  };

  if ('goalId' in updates && !updates.goalId) {
    payload.goalId = deleteField();
    payload.goalName = deleteField();
    payload.debtPaymentType = deleteField();
  } else if ('debtPaymentType' in updates && !updates.debtPaymentType) {
    payload.debtPaymentType = deleteField();
  }

  await updateDoc(itemRef, cleanFirestorePayload(payload));
}

/**
 * XÓA KHOẢN CHỜ
 */
export async function deletePendingExpense(
  householdId: string,
  id: string
): Promise<void> {
  if (!db) throw new Error('Firestore chưa được khởi tạo');

  const itemRef = doc(db, `households/${householdId}/pending_expenses`, id);
  await deleteDoc(itemRef);
}

/**
 * CHUYỂN KHOẢN CHỜ THÀNH GIAO DỊCH THỰC TẾ (1-TAP CONFIRM PAID)
 * Ghi vào sổ cái với addTransactionWithSummary, cập nhật goal nếu có, và đổi status = 'PAID'
 */
export async function convertPendingToTransaction(
  householdId: string,
  pendingItem: PendingExpense,
  paidBy: 'Chồng' | 'Vợ',
  paidByUid: string,
  paidDate?: string
): Promise<string> {
  if (!db) throw new Error('Firestore chưa được khởi tạo');

  const actualDate = paidDate || new Date().toISOString().substring(0, 10);

  // 1. Ghi giao dịch nguyên tử vào sổ cái
  const txPayload: Omit<Transaction, 'id' | 'createdAt' | 'timestamp'> = {
    amount: pendingItem.amount,
    type: 'EXPENSE',
    categoryId: pendingItem.categoryId,
    categoryName: pendingItem.categoryName,
    categoryKey: pendingItem.categoryKey,
    paidBy,
    paidByUid,
    note: pendingItem.note,
    date: actualDate
  };

  if (pendingItem.goalId) {
    txPayload.goalId = pendingItem.goalId;
    txPayload.goalName = pendingItem.goalName || '';
    if (pendingItem.debtPaymentType) {
      txPayload.debtPaymentType = pendingItem.debtPaymentType;
    }
  }

  const newTxId = await addTransactionWithSummary(householdId, txPayload);

  // 2. Cập nhật tiến độ Mục tiêu Tài chính nếu có (Chỉ trừ dư nợ gốc khi không phải là trả lãi)
  if (pendingItem.goalId) {
    const isDebt = pendingItem.categoryId === 'cat_debt' || pendingItem.categoryName.toLowerCase().includes('nợ') || Boolean(pendingItem.debtPaymentType);
    if (!(isDebt && pendingItem.debtPaymentType === 'INTEREST')) {
      await updateGoalProgress(
        householdId,
        pendingItem.goalId,
        pendingItem.amount,
        isDebt ? 'DEBT_PAYOFF' : 'SAVINGS'
      );
    }
  }

  // 3. Đánh dấu hoàn tất khoản chờ
  const itemRef = doc(db, `households/${householdId}/pending_expenses`, pendingItem.id);
  await updateDoc(itemRef, cleanFirestorePayload({
    status: 'PAID',
    paidAt: actualDate,
    paidBy,
    paidByUid,
    transactionId: newTxId,
    updatedAt: Date.now()
  }));

  return newTxId;
}

/**
 * ============================================================================
 * QUẢN LÝ THẺ TÍN DỤNG GIA ĐÌNH (CREDIT CARDS MANAGEMENT)
 * ============================================================================
 */

/**
 * LẮNG NGHE REALTIME DANH SÁCH THẺ TÍN DỤNG CỦA TỔ ẤM
 */
export function subscribeCreditCards(
  householdId: string,
  onData: (items: CreditCard[]) => void
): Unsubscribe {
  if (!db) return () => {};

  const colRef = collection(db, `households/${householdId}/credit_cards`);

  return onSnapshot(
    colRef,
    (snapshot) => {
      const list: CreditCard[] = [];
      snapshot.forEach((docSnap) => {
        list.push({ id: docSnap.id, ...docSnap.data() } as CreditCard);
      });
      // Sắp xếp theo ngày tạo
      list.sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
      onData(list);
    },
    (err) => {
      console.warn('Lỗi subscribeCreditCards:', err);
      onData([]);
    }
  );
}

/**
 * TỰ ĐỘNG KHỞI TẠO 3 THẺ MẪU (HSBC, MSB, BIDV JCB) NẾU TỔ ẤM CHƯA CÓ
 */
export async function seedMissingCreditCards(householdId: string): Promise<CreditCard[]> {
  if (!db) return DEFAULT_CREDIT_CARDS;

  const cardCol = collection(db, `households/${householdId}/credit_cards`);
  const writePromises = DEFAULT_CREDIT_CARDS.map((card) =>
    setDoc(doc(cardCol, card.id), cleanFirestorePayload({ ...card, householdId }))
  );
  await Promise.allSettled(writePromises);
  return DEFAULT_CREDIT_CARDS;
}

/**
 * TẠO THẺ TÍN DỤNG MỚI
 */
export async function addCreditCard(
  householdId: string,
  card: Omit<CreditCard, 'id' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  if (!db) throw new Error('Firestore chưa được khởi tạo');

  const colRef = collection(db, `households/${householdId}/credit_cards`);
  const newRef = doc(colRef);
  const now = new Date().toISOString();

  const newCard: CreditCard = {
    ...card,
    id: newRef.id,
    householdId,
    createdAt: now,
    updatedAt: Date.now()
  };

  await setDoc(newRef, cleanFirestorePayload(newCard));
  return newRef.id;
}

/**
 * CẬP NHẬT THÔNG TIN THẺ TÍN DỤNG
 */
export async function updateCreditCard(
  householdId: string,
  cardId: string,
  updates: Partial<CreditCard>
): Promise<void> {
  if (!db) throw new Error('Firestore chưa được khởi tạo');

  const cardRef = doc(db, `households/${householdId}/credit_cards`, cardId);
  const payload: Record<string, any> = {
    ...updates,
    updatedAt: Date.now()
  };

  if (updates.dueType === 'FIXED_DAY') {
    payload.daysAfterStatement = deleteField();
    payload.gracePeriodDays = deleteField();
  }

  await updateDoc(cardRef, cleanFirestorePayload(payload));
}

/**
 * XÓA THẺ TÍN DỤNG
 */
export async function deleteCreditCard(
  householdId: string,
  cardId: string
): Promise<void> {
  if (!db) throw new Error('Firestore chưa được khởi tạo');

  const cardRef = doc(db, `households/${householdId}/credit_cards`, cardId);
  await deleteDoc(cardRef);
}

/**
 * QUYẾT TOÁN CÁC GIAO DỊCH QUẸT THẺ TÍN DỤNG (1-TAP SETTLE)
 * Cập nhật isSettled = true, ngày quyết toán settledAt, người quyết toán settledBy
 * và lưu bản ghi đợt quyết toán SettlementBatch
 */
export async function settleCreditCardTransactions(
  householdId: string,
  cardId: string,
  txIds: string[],
  settledBy: 'Chồng' | 'Vợ',
  settledDate?: string,
  batchMetadata?: {
    cardName?: string;
    cardColor?: string;
    last4Digits?: string;
    amount?: number;
    cashbackAmount?: number;
    netAmount?: number;
    cashbackTxId?: string;
    cashbackTxIds?: string[];
    appliedCashbackTxIds?: string[];
    createdCashbackTxId?: string;
    statementDate?: string;
    dueDate?: string;
    mode?: 'STATEMENT_ONLY' | 'ALL';
    txSnapshots?: SettlementBatchTxSnapshot[];
  }
): Promise<string> {
  if (!db) throw new Error('Firestore chưa được khởi tạo');
  const firestoreDb = db;

  const actualDate = settledDate || new Date().toISOString().substring(0, 10);
  const batchId = `batch_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

  const appliedCbIds = batchMetadata?.appliedCashbackTxIds || [];
  const createdCbId = batchMetadata?.createdCashbackTxId;
  const allCbIds = Array.from(
    new Set([
      ...(batchMetadata?.cashbackTxIds || []),
      ...appliedCbIds,
      ...(createdCbId ? [createdCbId] : []),
      ...(batchMetadata?.cashbackTxId ? [batchMetadata.cashbackTxId] : [])
    ])
  );

  // 1. Cập nhật atomic trạng thái đã tất toán cho các khoản chi và cashback được cấn trừ
  const allTxIdsToSettle = Array.from(new Set([...txIds, ...appliedCbIds, ...(createdCbId ? [createdCbId] : [])]));
  const CHUNK_SIZE = 450;
  const nowTs = Date.now();

  for (let i = 0; i < allTxIdsToSettle.length; i += CHUNK_SIZE) {
    const chunk = allTxIdsToSettle.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(firestoreDb);
    chunk.forEach((txId) => {
      const txRef = doc(firestoreDb, `households/${householdId}/transactions`, txId);
      batch.update(
        txRef,
        cleanFirestorePayload({
          isSettled: true,
          settledAt: actualDate,
          settledBy,
          settlementBatchId: batchId,
          updatedAt: nowTs
        })
      );
    });
    await batch.commit();
  }

  // 2. Tạo bản ghi đợt quyết toán SettlementBatch
  try {
    const batchRef = doc(firestoreDb, `households/${householdId}/settlement_batches`, batchId);
    const rawAmount = batchMetadata?.amount || 0;
    const cbAmount = batchMetadata?.cashbackAmount || 0;
    const netAmt = batchMetadata?.netAmount !== undefined ? batchMetadata.netAmount : Math.max(0, rawAmount - cbAmount);

    await setDoc(batchRef, cleanFirestorePayload({
      id: batchId,
      householdId,
      cardId,
      cardName: batchMetadata?.cardName || '',
      cardColor: batchMetadata?.cardColor || '#0F3D39',
      last4Digits: batchMetadata?.last4Digits || '',
      amount: rawAmount,
      cashbackAmount: cbAmount > 0 ? cbAmount : undefined,
      netAmount: cbAmount > 0 ? netAmt : undefined,
      cashbackTxId: createdCbId || batchMetadata?.cashbackTxId,
      cashbackTxIds: allCbIds.length > 0 ? allCbIds : undefined,
      appliedCashbackTxIds: appliedCbIds.length > 0 ? appliedCbIds : undefined,
      createdCashbackTxId: createdCbId,
      statementDate: batchMetadata?.statementDate,
      dueDate: batchMetadata?.dueDate,
      mode: batchMetadata?.mode,
      txIds,
      settledAt: actualDate,
      settledBy,
      createdAt: Date.now(),
      txSnapshots: batchMetadata?.txSnapshots || []
    }));
  } catch (err) {
    console.warn('Lỗi khi lưu settlement_batch vào Firestore:', err);
  }

  return batchId;
}

/**
 * HOÀN TÁC ĐỢT QUYẾT TOÁN THẺ (UNDO BATCH SETTLEMENT)
 * - Khôi phục toàn bộ giao dịch chi tiêu + cashback đã có sẵn về trạng thái chưa quyết toán (isSettled: false)
 * - Chỉ xóa giao dịch cashback tự động tạo thêm lúc quyết toán (nếu có)
 * - Xóa batch record
 */
export async function undoSettlementBatch(
  householdId: string,
  batchId: string,
  txIds: string[],
  cashbackTxId?: string,
  appliedCashbackTxIds?: string[],
  createdCashbackTxId?: string
): Promise<void> {
  if (!db) throw new Error('Firestore chưa được khởi tạo');
  const firestoreDb = db;

  const appliedSet = new Set(appliedCashbackTxIds || []);
  // Giao dịch cashback tự động tạo lúc quyết toán (nếu không nằm trong appliedSet)
  const autoCreatedCbId = createdCashbackTxId || (cashbackTxId && !appliedSet.has(cashbackTxId) ? cashbackTxId : undefined);

  // 1. Khôi phục các khoản chi tiêu và cashback sẵn có về trạng thái chưa quyết toán
  const idsToRestore = Array.from(new Set([...txIds, ...(appliedCashbackTxIds || [])]));
  const CHUNK_SIZE = 450;
  const nowTs = Date.now();

  for (let i = 0; i < idsToRestore.length; i += CHUNK_SIZE) {
    const chunk = idsToRestore.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(firestoreDb);
    chunk.forEach((txId) => {
      const txRef = doc(firestoreDb, `households/${householdId}/transactions`, txId);
      batch.update(txRef, {
        isSettled: false,
        settledAt: deleteField(),
        settledBy: deleteField(),
        settlementBatchId: deleteField(),
        updatedAt: nowTs
      });
    });
    await batch.commit();
  }

  // 2. Chỉ thu hồi giao dịch thu nhập Cashback được tạo tự động trong lúc quyết toán
  if (autoCreatedCbId) {
    try {
      const cbTxRef = doc(firestoreDb, `households/${householdId}/transactions`, autoCreatedCbId);
      const cbSnap = await getDoc(cbTxRef);
      if (cbSnap.exists()) {
        const cbTx = { id: cbSnap.id, ...cbSnap.data() } as Transaction;
        await deleteTransactionWithSummary(householdId, cbTx);
      }
    } catch (err) {
      console.warn('Lỗi khi xóa giao dịch cashback đi kèm đợt quyết toán:', err);
    }
  }

  // 3. Xóa batch document nếu tồn tại (bỏ qua nếu là legacy batch)
  if (batchId && !batchId.startsWith('legacy_')) {
    try {
      const batchRef = doc(firestoreDb, `households/${householdId}/settlement_batches`, batchId);
      await deleteDoc(batchRef);
    } catch (err) {
      console.warn('Lỗi khi xóa settlement_batch:', err);
    }
  }
}

/**
 * HOÀN TÁC QUYẾT TOÁN CHO 1 GIAO DỊCH DUY NHẤT
 */
export async function undoSingleTransactionSettlement(
  householdId: string,
  txId: string
): Promise<void> {
  if (!db) throw new Error('Firestore chưa được khởi tạo');
  const txRef = doc(db, `households/${householdId}/transactions`, txId);
  await updateDoc(txRef, {
    isSettled: false,
    settledAt: deleteField(),
    settledBy: deleteField(),
    settlementBatchId: deleteField(),
    updatedAt: Date.now()
  });
}

/**
 * CẬP NHẬT THÔNG TIN QUYẾT TOÁN CỦA GIAO DỊCH (Ngày quyết toán, người trả)
 */
export async function updateTransactionSettlementInfo(
  householdId: string,
  txId: string,
  settledAt: string,
  settledBy: 'Chồng' | 'Vợ'
): Promise<void> {
  if (!db) throw new Error('Firestore chưa được khởi tạo');
  const txRef = doc(db, `households/${householdId}/transactions`, txId);
  await updateDoc(txRef, cleanFirestorePayload({
    settledAt,
    settledBy,
    updatedAt: Date.now()
  }));
}

/**
 * LẮNG NGHE REALTIME DANH SÁCH CÁC ĐỢT QUYẾT TOÁN (SETTLEMENT BATCHES)
 */
export function subscribeSettlementBatches(
  householdId: string,
  onData: (batches: SettlementBatch[]) => void
): Unsubscribe {
  if (!db) return () => {};

  const q = query(
    collection(db, `households/${householdId}/settlement_batches`),
    orderBy('createdAt', 'desc')
  );

  return onSnapshot(q, (snapshot) => {
    const list: SettlementBatch[] = [];
    snapshot.forEach((docSnap) => {
      list.push({ id: docSnap.id, ...docSnap.data() } as SettlementBatch);
    });
    onData(list);
  }, (err) => {
    console.warn('Lỗi subscribeSettlementBatches:', err);
    onData([]);
  });
}

/**
 * LẮNG NGHE REALTIME CÁC GIAO DỊCH QUẸT THẺ ĐÃ TẤT TOÁN
 * Dùng để tổng hợp lịch sử giao dịch và tự động nhận diện các đợt quyết toán cũ
 */
export function subscribeSettledCreditCardTransactions(
  householdId: string,
  onData: (transactions: Transaction[]) => void
): Unsubscribe {
  if (!db) return () => {};

  const q = query(
    collection(db, `households/${householdId}/transactions`),
    where('paymentMethod', '==', 'CREDIT_CARD'),
    where('isSettled', '==', true)
  );

  return onSnapshot(q, (snapshot) => {
    const list: Transaction[] = [];
    snapshot.forEach((docSnap) => {
      list.push({ id: docSnap.id, ...docSnap.data() } as Transaction);
    });
    list.sort((a, b) => (b.settledAt || b.date || '').localeCompare(a.settledAt || a.date || ''));
    onData(list);
  }, (err) => {
    console.warn('Lỗi subscribeSettledCreditCardTransactions:', err);
    onData([]);
  });
}

/**
 * LẮNG NGHE REALTIME TOÀN BỘ GIAO DỊCH QUẸT THẺ CHƯA TẤT TOÁN CỦA TỔ ẤM
 * Không lọc theo tháng để gom đủ các khoản quẹt từ tháng trước gối sang
 */
export function subscribeUnsettledCreditCardTransactions(
  householdId: string,
  onData: (transactions: Transaction[]) => void
): Unsubscribe {
  if (!db) return () => {};

  const q = query(
    collection(db, `households/${householdId}/transactions`),
    where('paymentMethod', '==', 'CREDIT_CARD'),
    where('isSettled', '==', false)
  );

  return onSnapshot(q, (snapshot) => {
    const list: Transaction[] = [];
    snapshot.forEach((docSnap) => {
      list.push({ id: docSnap.id, ...docSnap.data() } as Transaction);
    });
    // Sắp xếp giảm dần theo ngày chi tiêu
    list.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    onData(list);
  }, (err) => {
    console.warn('Lỗi subscribeUnsettledCreditCardTransactions:', err);
    onData([]);
  });
}

/**
 * LẮNG NGHE REALTIME CÁC GIAO DỊCH HOÀN TIỀN THẺ TÍN DỤNG (CASHBACK)
 * Dùng để thống kê tổng tiền hoàn lũy kế theo từng thẻ và hiển thị lịch sử cashback
 */
export function subscribeCardCashbackTransactions(
  householdId: string,
  onData: (transactions: Transaction[]) => void
): Unsubscribe {
  if (!db) return () => {};

  const q = query(
    collection(db, `households/${householdId}/transactions`),
    where('isCashback', '==', true)
  );

  return onSnapshot(q, (snapshot) => {
    const list: Transaction[] = [];
    snapshot.forEach((docSnap) => {
      list.push({ id: docSnap.id, ...docSnap.data() } as Transaction);
    });
    list.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    onData(list);
  }, (err) => {
    console.warn('Lỗi subscribeCardCashbackTransactions:', err);
    onData([]);
  });
}

/**
 * LẮNG NGHE REALTIME TOÀN BỘ GIAO DỊCH GẮN MỤC TIÊU TÀI CHÍNH (KHOẢN NỢ & TÍCH LŨY) CỦA TỔ ẤM
 * Không lọc theo tháng để gom đầy đủ lịch sử trả nợ / tích lũy xuyên suốt từ các tháng trước tới nay.
 */
export function subscribeGoalTransactions(
  householdId: string,
  onData: (transactions: Transaction[]) => void
): Unsubscribe {
  if (!db) return () => {};

  const q = query(
    collection(db, `households/${householdId}/transactions`),
    where('goalId', '>=', '')
  );

  return onSnapshot(q, (snapshot) => {
    const list: Transaction[] = [];
    snapshot.forEach((docSnap) => {
      list.push({ id: docSnap.id, ...docSnap.data() } as Transaction);
    });
    // Sắp xếp ngày mới nhất lên đầu, nếu cùng ngày thì theo timestamp
    list.sort((a, b) => {
      const dDiff = (b.date || '').localeCompare(a.date || '');
      if (dDiff !== 0) return dDiff;
      return (b.timestamp || 0) - (a.timestamp || 0);
    });
    onData(list);
  }, (err) => {
    console.warn('Lỗi subscribeGoalTransactions:', err);
    onData([]);
  });
}




