# مهامي اليومية | Daily Task Manager

تطبيق ويب احترافي لإدارة المهام اليومية — تصميم زجاجي (Glassmorphism)، دعم كامل للغة العربية (RTL)،
وضع ليلي/نهاري، عمل بدون إنترنت (PWA)، ومزامنة سحابية عبر Firebase.

## المحتويات

| الملف | الوصف |
|---|---|
| `index.html` | الهيكل الرئيسي لكل شاشات التطبيق |
| `style.css` | نظام التصميم الكامل (الألوان، الخطوط، الزجاجية، الاستجابة) |
| `script.js` | منطق التطبيق: الشاشات، المهام، التقويم، الإحصائيات، الإعدادات |
| `firebase.js` | كل التعامل مع Firebase Authentication و Firestore |
| `service-worker.js` | التخزين المؤقت ودعم العمل بدون إنترنت |
| `manifest.json` | إعدادات PWA (قابلية التثبيت على الجوال/الحاسوب) |
| `firebase.json` | إعدادات Firebase Hosting |
| `firestore.rules` | قواعد أمان قاعدة البيانات |
| `firestore.indexes.json` | الفهرس المركّب المطلوب لاستعلامات التقويم/الإحصائيات |

## هيكل قاعدة البيانات (Cloud Firestore)

```
users/{userId}/tasks/{YYYY-MM-DD}/items/{taskId}
    title       : string
    note        : string
    completed   : boolean
    priority    : "low" | "medium" | "high"
    dueTime     : "HH:mm" | null
    dateKey     : "YYYY-MM-DD"   // للفهرسة عبر collectionGroup
    userId      : string          // لتأمين الاستعلامات
    createdAt   : Timestamp
    updatedAt   : Timestamp
```

كل يوم يُنشأ تلقائيًا كمستند فرعي أول ما تُضاف له مهمة، ولا يُحذف أبدًا، مما يحقق
"الاحتفاظ بالتاريخ إلى الأبد" كما هو مطلوب.

## خطوات الإعداد

### 1) إنشاء مشروع Firebase
1. اذهب إلى [console.firebase.google.com](https://console.firebase.google.com) وأنشئ مشروعًا جديدًا.
2. من **Authentication → Sign-in method** فعّل: **Google**، **Apple**، و **Email/Password**.
   - لتفعيل Apple تحتاج حساب Apple Developer وربط Service ID — راجع
     [توثيق Firebase الرسمي](https://firebase.google.com/docs/auth/web/apple).
3. من **Firestore Database** أنشئ قاعدة بيانات (وضع Production).
4. من **Project settings → General** أضف تطبيق ويب جديد وانسخ بيانات `firebaseConfig`.

### 2) ربط بيانات المشروع
افتح `firebase.js` واستبدل القيم التالية ببيانات مشروعك:

```js
const firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT.appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID",
};
```

### 3) نشر قواعد الأمان والفهرس
```bash
npm install -g firebase-tools
firebase login
firebase init   # اختر Hosting + Firestore، واربطه بمشروعك
firebase deploy --only firestore:rules,firestore:indexes
```
> ملاحظة: أول استعلام فعلي من التطبيق (فتح التقويم أو الإحصائيات) قد يطلب من Firestore
> إنشاء الفهرس تلقائيًا عبر رابط في رسالة الخطأ بالكونسول — يمكنك الضغط عليه بدلًا من
> الأمر أعلاه إن كنت تفضل ذلك.

### 4) التشغيل محليًا
يعتمد المشروع على وحدات ES Modules، لذا يجب تشغيله عبر خادم محلي (وليس فتح الملف مباشرة):
```bash
npx serve .
# أو
python3 -m http.server 8080
```
ثم افتح `http://localhost:8080`.

### 5) النشر على Firebase Hosting
```bash
firebase deploy --only hosting
```

## أيقونات PWA
أضف الأيقونات التالية داخل مجلد `icons/` (أحجام PNG):
- `icon-192.png`, `icon-512.png` (أيقونة عادية)
- `icon-maskable-192.png`, `icon-maskable-512.png` (أيقونة قابلة للقص، بخلفية ممتلئة)

## الميزات المنفذة

- **لوحة تحكم**: التاريخ واليوم تلقائيًا، دائرة تقدّم متحركة، نسبة الإنجاز، إجمالي/مكتمل/متبقي.
- **المهام**: إضافة/تعديل/حذف/إكمال، أولوية (منخفضة/متوسطة/عالية)، ملاحظات، وقت مستحق، بحث، وفلترة.
- **التقويم**: عرض شهري، تنقل بين الشهور، نقاط تدل على وجود مهام وحالتها، إنشاء يوم تلقائيًا، احتفاظ دائم بالسجل.
- **قاعدة بيانات سحابية**: Firebase Authentication + Cloud Firestore بمزامنة لحظية (real-time).
- **مصادقة**: Google، Apple، بريد إلكتروني (تسجيل دخول وإنشاء حساب)، تسجيل خروج.
- **إحصائيات**: إنجاز يومي/أسبوعي/شهري عبر Chart.js، درجة إنتاجية، توزيع الأولويات.
- **إشعارات**: إذن المتصفح، تذكير قبل موعد المهمة بـ10 دقائق، تذكير يومي الساعة 9 صباحًا
  (تعمل أثناء فتح التطبيق في المتصفح — للإشعارات الفورية حتى مع إغلاق المتصفح
  يلزم ربط Firebase Cloud Messaging وخادم خلفي لجدولة الإرسال).
- **PWA/بدون إنترنت**: Service Worker يخزّن الملفات الأساسية، ومخزن Firestore المحلي الدائم
  (`persistentLocalCache`) يحفظ التغييرات ويزامنها تلقائيًا عند عودة الاتصال.
- **نسخ احتياطي**: تصدير JSON/PDF/Excel (يتم تحميل مكتبات jsPDF و SheetJS ديناميكيًا فقط
  عند الحاجة تحقيقًا لمبدأ Lazy Loading)، واستيراد نسخة JSON.
- **إعدادات**: المظهر (ليلي/نهاري)، حجم الخط، إعدادات الإشعارات.
- **أمان**: قواعد Firestore تمنع أي مستخدم من الوصول لبيانات غيره (`firestore.rules`).
- **أداء**: تحميل كسول لمكتبات التصدير، خطوط بصيغة `swap`، طلبات مصغّرة، وتغليف SEO أساسي
  عبر `meta description` و Open Graph.

## ملاحظات تقنية

- تسجيل الدخول عبر Apple يتطلب نطاقًا (domain) مُتحقق منه في Apple Developer، ولن يعمل من
  `localhost` مباشرة في بعض الإعدادات — اختبره بعد النشر على Firebase Hosting.
- التطبيق يستخدم Tailwind عبر CDN لأدوات مساعدة سريعة فقط؛ التصميم الأساسي (الزجاجية،
  الحركات، دعم RTL) مكتوب بالكامل في `style.css` لضمان تحكم دقيق وأداء أفضل من بناء Tailwind الكامل.
- لإنتاج فعلي (production) يُنصح باستبدال CDN الخاص بـ Tailwind بخط بناء (build step) وتفعيل
  purge للـ CSS غير المستخدم.

---
بُني باستخدام HTML5, CSS3, Tailwind CSS, JavaScript ES6, Firebase (Auth + Firestore + Hosting), Chart.js, Service Worker.
