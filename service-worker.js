/**
 * service-worker.js
 * ------------------
 * يوفر عمل التطبيق بدون إنترنت (Offline First) عبر تخزين الملفات الأساسية،
 * ويعتمد على المخزن المحلي الدائم لـ Firestore (persistentLocalCache) للمزامنة التلقائية
 * للبيانات بمجرد عودة الاتصال بالإنترنت.
 */

const CACHE_NAME = "daily-task-manager-v1";
const CORE_ASSETS = [
  "/",
  "/index.html",
  "/style.css",
  "/script.js",
  "/firebase.js",
  "/manifest.json",
];

// عند التثبيت: تخزين الملفات الأساسية
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).then(() => self.skipWaiting())
  );
});

// عند التفعيل: حذف أي نسخ كاش قديمة
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// استراتيجية: Network First مع رجوع للـ Cache عند فشل الاتصال
// (تناسب تطبيق يعتمد بياناته الحية من Firestore، مع ضمان عمل الواجهة دومًا)
self.addEventListener("fetch", (event) => {
  const { request } = event;

  // تجاهل طلبات غير GET وطلبات Firebase/Google APIs (تُدار بواسطة SDK نفسه)
  if (request.method !== "GET" || request.url.includes("googleapis") || request.url.includes("gstatic")) {
    return;
  }

  event.respondWith(
    fetch(request)
      .then((response) => {
        const clone = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
        return response;
      })
      .catch(() => caches.match(request).then((cached) => cached || caches.match("/index.html")))
  );
});

// دعم التزامن في الخلفية عند عودة الاتصال (تُشغَّل من script.js عبر sync manager إن كان مدعومًا)
self.addEventListener("sync", (event) => {
  if (event.tag === "sync-tasks") {
    // Firestore's persistentLocalCache يتكفل بالمزامنة الفعلية تلقائيًا؛
    // هذا الحدث هنا فقط لإعلام الواجهة بأن الاتصال عاد.
    event.waitUntil(
      self.clients.matchAll().then((clients) => {
        clients.forEach((client) => client.postMessage({ type: "SYNC_TASKS" }));
      })
    );
  }
});

// إشعارات مجدولة (Daily Reminder / Task Reminder) تُرسل عبر postMessage من script.js
self.addEventListener("message", (event) => {
  if (event.data?.type === "SHOW_NOTIFICATION") {
    const { title, options } = event.data.payload;
    self.registration.showNotification(title, options);
  }
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window" }).then((clientsArr) => {
      const client = clientsArr.find((c) => "focus" in c);
      if (client) return client.focus();
      return self.clients.openWindow("/index.html");
    })
  );
});
