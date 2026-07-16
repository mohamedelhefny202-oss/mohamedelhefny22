/**
 * firebase.js
 * -----------
 * كل التعامل مع Firebase (المصادقة + قاعدة البيانات Firestore) موجود هنا فقط.
 * باقي الملفات (script.js) تستدعي الدوال الجاهزة من هنا ولا تتعامل مع Firebase مباشرة.
 *
 * ⚠️ قبل التشغيل: استبدل القيم في firebaseConfig ببيانات مشروعك من Firebase Console.
 *    راجع README.md لخطوات الإعداد الكاملة.
 */

// ------------------------------------------------------------------
// استيراد Firebase SDK (النسخة المعيارية Modular v10) عبر CDN
// ------------------------------------------------------------------
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  GoogleAuthProvider,
  OAuthProvider,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  updateProfile,
  signOut,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  collection,
  collectionGroup,
  query,
  where,
  serverTimestamp,
  Timestamp,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// ------------------------------------------------------------------
// إعدادات مشروع Firebase الخاص بك — استبدل هذه القيم
// ------------------------------------------------------------------
const firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT.appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID",
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

// تفعيل التخزين المحلي الدائم (يدعم العمل بدون إنترنت + المزامنة التلقائية عند عودة الاتصال)
const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});

// ------------------------------------------------------------------
// المصادقة (Authentication)
// ------------------------------------------------------------------

/** تسجيل الدخول عبر Google */
export async function loginWithGoogle() {
  const provider = new GoogleAuthProvider();
  return signInWithPopup(auth, provider);
}

/** تسجيل الدخول عبر Apple */
export async function loginWithApple() {
  const provider = new OAuthProvider("apple.com");
  return signInWithPopup(auth, provider);
}

/** إنشاء حساب جديد بالبريد الإلكتروني */
export async function registerWithEmail(name, email, password) {
  const cred = await createUserWithEmailAndPassword(auth, email, password);
  if (name) await updateProfile(cred.user, { displayName: name });
  return cred;
}

/** تسجيل الدخول بالبريد الإلكتروني */
export async function loginWithEmail(email, password) {
  return signInWithEmailAndPassword(auth, email, password);
}

/** تسجيل الخروج */
export async function logout() {
  return signOut(auth);
}

/** الاستماع لحالة تسجيل الدخول (يُستدعى مرة واحدة عند بدء التطبيق) */
export function watchAuthState(callback) {
  return onAuthStateChanged(auth, callback);
}

export { auth };

// ------------------------------------------------------------------
// المهام (Firestore)
// المسار: users/{userId}/tasks/{YYYY-MM-DD}/items/{taskId}
// كل يوم عبارة عن مستند فرعي يحتوي مجموعة items، وهذا يحقق:
//  - إنشاء يوم جديد تلقائيًا (أول مهمة تُنشئ المستند)
//  - الاحتفاظ بالتاريخ إلى الأبد (لا حذف تلقائي لأي يوم)
// ------------------------------------------------------------------

function tasksCollection(userId, dateKey) {
  return collection(db, "users", userId, "tasks", dateKey, "items");
}

/** الاستماع اللحظي لمهام يوم معيّن (real-time sync) */
export function watchDayTasks(userId, dateKey, callback) {
  return onSnapshot(tasksCollection(userId, dateKey), (snapshot) => {
    const tasks = [];
    snapshot.forEach((d) => tasks.push({ id: d.id, ...d.data() }));
    tasks.sort((a, b) => (a.createdAt?.seconds || 0) - (b.createdAt?.seconds || 0));
    callback(tasks);
  });
}

/** إضافة مهمة جديدة (ينشئ اليوم تلقائيًا إن لم يكن موجودًا) */
export async function addTask(userId, dateKey, task) {
  const id = crypto.randomUUID();
  const ref = doc(tasksCollection(userId, dateKey), id);
  await setDoc(ref, {
    title: task.title,
    note: task.note || "",
    completed: false,
    priority: task.priority || "medium",
    dueTime: task.dueTime || null,
    dateKey, // مخزّن أيضًا داخل المستند لدعم استعلامات collectionGroup (التقويم/الإحصائيات)
    userId, // يلزم لتصفية استعلامات collectionGroup الخاصة بالمستخدم فقط
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return id;
}

/**
 * استعلام على نطاق تواريخ (لأغراض التقويم والإحصائيات) عبر collectionGroup.
 * يتطلب فهرس Firestore مركّب على (userId, dateKey) — راجع README لإنشائه تلقائيًا
 * (Firebase يقترحه في رسالة الخطأ عند أول استخدام مع رابط مباشر لإنشائه).
 */
export function watchRangeTasks(userId, startDateKey, endDateKey, callback) {
  const q = query(
    collectionGroup(db, "items"),
    where("userId", "==", userId),
    where("dateKey", ">=", startDateKey),
    where("dateKey", "<=", endDateKey)
  );
  return onSnapshot(q, (snapshot) => {
    const tasks = [];
    snapshot.forEach((d) => tasks.push({ id: d.id, ...d.data() }));
    callback(tasks);
  });
}

/** تعديل مهمة */
export async function updateTask(userId, dateKey, taskId, changes) {
  const ref = doc(tasksCollection(userId, dateKey), taskId);
  await updateDoc(ref, { ...changes, updatedAt: serverTimestamp() });
}

/** حذف مهمة */
export async function deleteTask(userId, dateKey, taskId) {
  const ref = doc(tasksCollection(userId, dateKey), taskId);
  await deleteDoc(ref);
}

/** تبديل حالة الإكمال */
export async function toggleTaskCompleted(userId, dateKey, taskId, completed) {
  return updateTask(userId, dateKey, taskId, { completed });
}

export { Timestamp };
