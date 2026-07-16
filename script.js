/**
 * script.js
 * ---------
 * منطق التطبيق الكامل: المصادقة، لوحة التحكم، المهام، التقويم، الإحصائيات،
 * الإعدادات، الإشعارات، النسخ الاحتياطي، ووضع عدم الاتصال (PWA).
 * كل التعامل مع Firebase يتم عبر الدوال المستوردة من firebase.js فقط.
 */

import {
  auth,
  watchAuthState,
  loginWithGoogle,
  loginWithApple,
  loginWithEmail,
  registerWithEmail,
  logout,
  watchDayTasks,
  watchRangeTasks,
  addTask,
  updateTask,
  deleteTask,
  toggleTaskCompleted,
} from "./firebase.js";

/* ==========================================================================
   1) أدوات مساعدة عامة
   ========================================================================== */
const $ = (sel, ctx = document) => ctx.querySelector(sel);
const $$ = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));

const AR_DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const AR_MONTHS = [
  "يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو",
  "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر",
];

function pad(n) { return String(n).padStart(2, "0"); }
function toDateKey(date) { return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`; }
function fromDateKey(key) { const [y, m, d] = key.split("-").map(Number); return new Date(y, m - 1, d); }
function isSameDay(a, b) { return toDateKey(a) === toDateKey(b); }
function formatFullDate(date) { return `${date.getDate()} ${AR_MONTHS[date.getMonth()]} ${date.getFullYear()}`; }

function showToast(message, type = "success") {
  const stack = $("#toastStack");
  const el = document.createElement("div");
  el.className = `toast glass ${type}`;
  const icon =
    type === "success"
      ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>'
      : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/></svg>';
  el.innerHTML = `${icon}<span>${message}</span>`;
  stack.appendChild(el);
  setTimeout(() => {
    el.classList.add("hide");
    setTimeout(() => el.remove(), 300);
  }, 2600);
}

/* ==========================================================================
   2) الحالة العامة للتطبيق
   ========================================================================== */
const state = {
  user: null,
  currentView: "dashboard",
  today: new Date(),
  todayTasks: [],
  calendarCursor: new Date(), // شهر التقويم المعروض حاليًا
  selectedCalendarDate: new Date(),
  calendarDayTasks: [],
  monthRangeTasks: [], // لعرض النقاط في التقويم
  statsRangeTasks: [], // آخر 30 يومًا للإحصائيات
  filters: { search: "", status: "all" },
  editingTask: null, // { dateKey, id } عند التعديل
  unsub: { today: null, calDay: null, monthRange: null, statsRange: null },
  settings: {
    theme: localStorage.getItem("dtm_theme") || "light",
    fontSize: localStorage.getItem("dtm_font") || "1",
    taskReminder: localStorage.getItem("dtm_notif_task") === "1",
    dailyReminder: localStorage.getItem("dtm_notif_daily") === "1",
  },
};

/* ==========================================================================
   3) الوضع الليلي/النهاري + حجم الخط
   ========================================================================== */
function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  state.settings.theme = theme;
  localStorage.setItem("dtm_theme", theme);
  $$("[data-theme-btn]").forEach((b) => b.classList.toggle("active", b.dataset.themeBtn === theme));
  $$("[data-theme-opt]").forEach((b) => b.classList.toggle("active", b.dataset.themeOpt === theme));
  $("#taskModalOverlay").style.colorScheme = theme;
}
function applyFontSize(size) {
  document.documentElement.style.setProperty("--font-scale", size);
  state.settings.fontSize = size;
  localStorage.setItem("dtm_font", size);
  $$("[data-font-opt]").forEach((b) => b.classList.toggle("active", b.dataset.fontOpt === String(size)));
}

/* ==========================================================================
   4) التنقل بين الشاشات (Views)
   ========================================================================== */
const VIEW_TITLES = {
  dashboard: ["الرئيسية", "نظرة عامة على يومك"],
  tasks: ["المهام", "أدر مهامك اليومية بسهولة"],
  calendar: ["التقويم", "تصفح مهامك عبر الأيام والشهور"],
  stats: ["الإحصائيات", "تابع إنتاجيتك بمرور الوقت"],
  settings: ["الإعدادات", "خصص تجربتك داخل التطبيق"],
};

function switchView(view) {
  state.currentView = view;
  $$(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${view}`));
  $$(".nav-item[data-view]").forEach((n) => n.classList.toggle("active", n.dataset.view === view));
  $$(".mobile-bottom-nav [data-view]").forEach((n) => n.classList.toggle("active", n.dataset.view === view));
  $("#pageTitle").textContent = VIEW_TITLES[view][0];
  $("#pageSub").textContent = VIEW_TITLES[view][1];
  closeSidebar();

  if (view === "stats") renderCharts();
  if (view === "calendar") renderCalendar();
}

function openSidebar() { $("#sidebar").classList.add("open"); $("#sidebarBackdrop").classList.add("open"); }
function closeSidebar() { $("#sidebar").classList.remove("open"); $("#sidebarBackdrop").classList.remove("open"); }

/* ==========================================================================
   5) المصادقة (Authentication)
   ========================================================================== */
function setAuthError(id, msg) { $(`#${id}`).textContent = msg || ""; }

function translateAuthError(err) {
  const map = {
    "auth/invalid-email": "البريد الإلكتروني غير صالح",
    "auth/user-not-found": "لا يوجد حساب بهذا البريد",
    "auth/wrong-password": "كلمة المرور غير صحيحة",
    "auth/invalid-credential": "بيانات الدخول غير صحيحة",
    "auth/email-already-in-use": "هذا البريد مستخدم بالفعل",
    "auth/weak-password": "كلمة المرور ضعيفة (6 أحرف على الأقل)",
    "auth/popup-closed-by-user": "تم إغلاق نافذة تسجيل الدخول",
    "auth/network-request-failed": "تحقق من اتصالك بالإنترنت",
  };
  return map[err.code] || "حدث خطأ، يرجى المحاولة مرة أخرى";
}

function initAuthUI() {
  $$("[data-authtab]").forEach((tab) => {
    tab.addEventListener("click", () => {
      $$("[data-authtab]").forEach((t) => t.classList.remove("active"));
      tab.classList.add("active");
      $$("[data-authform]").forEach((f) => (f.style.display = f.dataset.authform === tab.dataset.authtab ? "block" : "none"));
    });
  });

  $("#loginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    setAuthError("loginError", "");
    try {
      await loginWithEmail($("#loginEmail").value.trim(), $("#loginPassword").value);
    } catch (err) {
      setAuthError("loginError", translateAuthError(err));
    }
  });

  $("#signupForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    setAuthError("signupError", "");
    try {
      await registerWithEmail($("#signupName").value.trim(), $("#signupEmail").value.trim(), $("#signupPassword").value);
      showToast("تم إنشاء الحساب بنجاح، مرحبًا بك!");
    } catch (err) {
      setAuthError("signupError", translateAuthError(err));
    }
  });

  $("#googleLoginBtn").addEventListener("click", async () => {
    try { await loginWithGoogle(); } catch (err) { showToast(translateAuthError(err), "error"); }
  });
  $("#appleLoginBtn").addEventListener("click", async () => {
    try { await loginWithApple(); } catch (err) { showToast(translateAuthError(err), "error"); }
  });

  $("#logoutBtn").addEventListener("click", handleLogout);
  $("#settingsLogoutBtn").addEventListener("click", handleLogout);
}

async function handleLogout() {
  Object.values(state.unsub).forEach((u) => u && u());
  await logout();
  showToast("تم تسجيل الخروج");
}

function renderUserUI(user) {
  const name = user.displayName || user.email?.split("@")[0] || "مستخدم";
  $("#userName").textContent = name;
  $("#userEmail").textContent = user.email || "";
  $("#settingsUserEmail").textContent = user.email || "";
  const avatar = $("#userAvatar");
  if (user.photoURL) {
    avatar.innerHTML = `<img src="${user.photoURL}" alt="${name}" loading="lazy" />`;
  } else {
    avatar.textContent = name.charAt(0).toUpperCase();
  }
}

/* ==========================================================================
   6) لوحة التحكم (Dashboard)
   ========================================================================== */
const RING_CIRCUMFERENCE = 2 * Math.PI * 68;

function computeStats(tasks) {
  const total = tasks.length;
  const completed = tasks.filter((t) => t.completed).length;
  const pending = total - completed;
  const percent = total === 0 ? 0 : Math.round((completed / total) * 100);
  return { total, completed, pending, percent };
}

function renderDashboard() {
  const { total, completed, pending, percent } = computeStats(state.todayTasks);

  $("#statTotal").textContent = total;
  $("#statCompleted").textContent = completed;
  $("#statPending").textContent = pending;
  $("#pendingBadge").textContent = pending;

  $("#progressPercent").textContent = `${percent}%`;
  const ring = $("#progressRing");
  ring.style.strokeDasharray = `${RING_CIRCUMFERENCE}`;
  ring.style.strokeDashoffset = `${RING_CIRCUMFERENCE - (percent / 100) * RING_CIRCUMFERENCE}`;
  const ringColor = percent >= 100 ? "#00D9C0" : percent >= 50 ? "#6C5CE7" : "#FF6B6B";
  ring.setAttribute("stroke", ringColor);

  $("#todayDayName").textContent = AR_DAYS[state.today.getDay()];
  $("#todayDate").textContent = formatFullDate(state.today);

  renderTaskList($("#dashTaskList"), state.todayTasks.slice(0, 5), toDateKey(state.today));
}

/* ==========================================================================
   7) قائمة المهام (عرض + بحث + فلترة)
   ========================================================================== */
function priorityLabel(p) { return { high: "عالية", medium: "متوسطة", low: "منخفضة" }[p] || "متوسطة"; }
function priorityIcon() {
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><circle cx="12" cy="12" r="5"/></svg>';
}

function taskItemHTML(task, dateKey) {
  const note = task.note ? `<p class="task-note">${escapeHTML(task.note)}</p>` : "";
  const time = task.dueTime ? `<span class="badge time">⏰ ${task.dueTime}</span>` : "";
  return `
    <li class="task-item glass" data-id="${task.id}" data-date="${dateKey}">
      <button class="task-check" data-action="toggle" aria-label="إكمال المهمة">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>
      </button>
      <div class="task-body">
        <p class="task-title">${escapeHTML(task.title)}</p>
        ${note}
        <div class="task-meta">
          <span class="badge priority-${task.priority}">${priorityIcon()}${priorityLabel(task.priority)}</span>
          ${time}
        </div>
      </div>
      <div class="task-actions">
        <button data-action="edit" aria-label="تعديل">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/></svg>
        </button>
        <button data-action="delete" class="del-btn" aria-label="حذف">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6h14z"/></svg>
        </button>
      </div>
    </li>`;
}

function escapeHTML(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

function emptyStateHTML(message, sub) {
  return `
    <li class="empty-state" style="list-style:none;">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
      <strong>${message}</strong>
      <p>${sub}</p>
    </li>`;
}

function renderTaskList(container, tasks, dateKey) {
  if (tasks.length === 0) {
    container.innerHTML = emptyStateHTML("لا توجد مهام", "استمتع بوقتك أو أضف مهمة جديدة!");
    return;
  }
  container.innerHTML = tasks.map((t) => taskItemHTML(t, dateKey)).join("");
}

function getFilteredTodayTasks() {
  const { search, status } = state.filters;
  return state.todayTasks.filter((t) => {
    if (status === "pending" && t.completed) return false;
    if (status === "completed" && !t.completed) return false;
    if (search && !t.title.toLowerCase().includes(search) && !(t.note || "").toLowerCase().includes(search)) return false;
    return true;
  });
}

function renderTasksView() {
  renderTaskList($("#tasksFullList"), getFilteredTodayTasks(), toDateKey(state.today));
}

// تفويض الأحداث (Event Delegation) لكل قوائم المهام
document.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-action]");
  if (!btn) return;
  const li = btn.closest(".task-item");
  if (!li) return;
  const { id, date } = li.dataset;
  const action = btn.dataset.action;

  if (action === "toggle") {
    const isCompleted = li.classList.contains("completed");
    li.classList.toggle("completed");
    try {
      await toggleTaskCompleted(state.user.uid, date, id, !isCompleted);
    } catch (err) {
      li.classList.toggle("completed");
      showToast("تعذر تحديث المهمة", "error");
    }
  }

  if (action === "delete") {
    li.classList.add("removing");
    try {
      await deleteTask(state.user.uid, date, id);
      showToast("تم حذف المهمة");
    } catch (err) {
      li.classList.remove("removing");
      showToast("تعذر حذف المهمة", "error");
    }
  }

  if (action === "edit") {
    const source = date === toDateKey(state.today) ? state.todayTasks : state.calendarDayTasks;
    const task = source.find((t) => t.id === id);
    if (task) openTaskModal({ mode: "edit", dateKey: date, task });
  }
});

/* ==========================================================================
   8) نافذة إضافة/تعديل مهمة
   ========================================================================== */
function openTaskModal({ mode, dateKey, task }) {
  state.editingTask = mode === "edit" ? { dateKey, id: task.id } : null;
  $("#taskModalTitle").textContent = mode === "edit" ? "تعديل المهمة" : "مهمة جديدة";
  $("#taskDateInput").value = dateKey || toDateKey(state.today);
  $("#taskTitleInput").value = task?.title || "";
  $("#taskNoteInput").value = task?.note || "";
  $("#taskTimeInput").value = task?.dueTime || "";
  setPriority(task?.priority || "medium");
  $("#taskModalOverlay").classList.add("open");
  setTimeout(() => $("#taskTitleInput").focus(), 300);
}
function closeTaskModal() {
  $("#taskModalOverlay").classList.remove("open");
  state.editingTask = null;
  $("#taskForm").reset();
}
function setPriority(p) {
  $$(".priority-picker button").forEach((b) => b.classList.toggle("active", b.dataset.p === p));
}
function getSelectedPriority() {
  return $(".priority-picker button.active")?.dataset.p || "medium";
}

function initTaskModal() {
  $("#closeTaskModal").addEventListener("click", closeTaskModal);
  $("#cancelTaskModal").addEventListener("click", closeTaskModal);
  $("#taskModalOverlay").addEventListener("click", (e) => { if (e.target.id === "taskModalOverlay") closeTaskModal(); });
  $$(".priority-picker button").forEach((b) => b.addEventListener("click", () => setPriority(b.dataset.p)));

  const openNew = (dateKey) => openTaskModal({ mode: "new", dateKey: dateKey || toDateKey(state.today) });
  $("#fabAddTask").addEventListener("click", () => openNew());
  $("#addTaskTopBtn").addEventListener("click", () => openNew());
  $("#addTaskForDayBtn").addEventListener("click", () => openNew(toDateKey(state.selectedCalendarDate)));

  $("#taskForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const newDateKey = $("#taskDateInput").value;
    const payload = {
      title: $("#taskTitleInput").value.trim(),
      note: $("#taskNoteInput").value.trim(),
      dueTime: $("#taskTimeInput").value || null,
      priority: getSelectedPriority(),
    };
    if (!payload.title) return;

    const saveBtn = $("#saveTaskBtn");
    saveBtn.disabled = true;
    try {
      if (state.editingTask) {
        const { dateKey: oldKey, id } = state.editingTask;
        if (oldKey === newDateKey) {
          await updateTask(state.user.uid, oldKey, id, payload);
        } else {
          // تغيير التاريخ يعني نقل المهمة إلى مسار يوم مختلف
          await deleteTask(state.user.uid, oldKey, id);
          await addTask(state.user.uid, newDateKey, payload);
        }
        showToast("تم تحديث المهمة");
      } else {
        await addTask(state.user.uid, newDateKey, payload);
        showToast("تمت إضافة المهمة");
      }
      closeTaskModal();
    } catch (err) {
      showToast("حدث خطأ أثناء الحفظ", "error");
    } finally {
      saveBtn.disabled = false;
    }
  });
}

/* ==========================================================================
   9) التقويم
   ========================================================================== */
function renderCalendarDow() {
  $("#calendarDow").innerHTML = AR_DAYS.map((d) => `<div class="calendar-dow">${d}</div>`).join("");
}

function dayHasTasks(dateKey) {
  const dayTasks = state.monthRangeTasks.filter((t) => t.dateKey === dateKey);
  return { total: dayTasks.length, completed: dayTasks.filter((t) => t.completed).length };
}

function renderCalendar() {
  const cursor = state.calendarCursor;
  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  $("#calMonthLabel").textContent = `${AR_MONTHS[month]} ${year}`;

  const firstOfMonth = new Date(year, month, 1);
  const startOffset = firstOfMonth.getDay(); // 0 = الأحد
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const daysInPrevMonth = new Date(year, month, 0).getDate();

  const cells = [];
  for (let i = startOffset - 1; i >= 0; i--) {
    cells.push({ day: daysInPrevMonth - i, date: new Date(year, month - 1, daysInPrevMonth - i), other: true });
  }
  for (let d = 1; d <= daysInMonth; d++) cells.push({ day: d, date: new Date(year, month, d), other: false });
  while (cells.length % 7 !== 0) {
    const nextDay = cells.length - (startOffset + daysInMonth) + 1;
    cells.push({ day: nextDay, date: new Date(year, month + 1, nextDay), other: true });
  }

  $("#calendarGrid").innerHTML = cells
    .map((c) => {
      const key = toDateKey(c.date);
      const { total, completed } = dayHasTasks(key);
      const isToday = isSameDay(c.date, new Date());
      const isSelected = isSameDay(c.date, state.selectedCalendarDate);
      let dots = "";
      if (total > 0) {
        dots = `<div class="dot-row">${completed === total ? '<span class="dot"></span>' : '<span class="dot pending"></span>'}</div>`;
      }
      return `<button type="button" class="calendar-day ${c.other ? "other-month" : ""} ${isToday ? "today" : ""} ${isSelected ? "selected" : ""}" data-date="${key}">
        <span>${c.day}</span>${dots}
      </button>`;
    })
    .join("");

  watchMonthRange();
}

function watchMonthRange() {
  if (state.unsub.monthRange) state.unsub.monthRange();
  const year = state.calendarCursor.getFullYear();
  const month = state.calendarCursor.getMonth();
  const start = toDateKey(new Date(year, month, 1));
  const end = toDateKey(new Date(year, month + 1, 0));
  state.unsub.monthRange = watchRangeTasks(state.user.uid, start, end, (tasks) => {
    state.monthRangeTasks = tasks;
    // إعادة رسم النقاط فقط دون إعادة بناء الشبكة بالكامل لتفادي الوميض
    $$(".calendar-day").forEach((cell) => {
      const key = cell.dataset.date;
      const dayTasks = tasks.filter((t) => t.dateKey === key);
      const dotRow = cell.querySelector(".dot-row");
      if (dayTasks.length === 0) { if (dotRow) dotRow.remove(); return; }
      const allDone = dayTasks.every((t) => t.completed);
      const html = `<div class="dot-row">${allDone ? '<span class="dot"></span>' : '<span class="dot pending"></span>'}</div>`;
      if (dotRow) dotRow.outerHTML = html; else cell.insertAdjacentHTML("beforeend", html);
    });
  });
}

function selectCalendarDay(dateKey) {
  state.selectedCalendarDate = fromDateKey(dateKey);
  $$(".calendar-day").forEach((c) => c.classList.toggle("selected", c.dataset.date === dateKey));
  $("#dayPanelTitle").textContent = `مهام يوم ${formatFullDate(state.selectedCalendarDate)}`;

  if (state.unsub.calDay) state.unsub.calDay();
  state.unsub.calDay = watchDayTasks(state.user.uid, dateKey, (tasks) => {
    state.calendarDayTasks = tasks;
    renderTaskList($("#dayPanelList"), tasks, dateKey);
  });
}

function initCalendar() {
  renderCalendarDow();
  $("#calPrevBtn").addEventListener("click", () => {
    state.calendarCursor = new Date(state.calendarCursor.getFullYear(), state.calendarCursor.getMonth() - 1, 1);
    renderCalendar();
  });
  $("#calNextBtn").addEventListener("click", () => {
    state.calendarCursor = new Date(state.calendarCursor.getFullYear(), state.calendarCursor.getMonth() + 1, 1);
    renderCalendar();
  });
  $("#calendarGrid").addEventListener("click", (e) => {
    const cell = e.target.closest(".calendar-day");
    if (cell) selectCalendarDay(cell.dataset.date);
  });
  selectCalendarDay(toDateKey(state.selectedCalendarDate));
}

/* ==========================================================================
   10) الإحصائيات
   ========================================================================== */
let charts = { weekly: null, monthly: null, priority: null };

function chartColors() {
  const dark = state.settings.theme === "dark";
  return { grid: dark ? "rgba(255,255,255,0.08)" : "rgba(20,20,45,0.08)", text: dark ? "#a0a4b8" : "#6b7080" };
}

function renderCharts() {
  if (typeof Chart === "undefined") { setTimeout(renderCharts, 200); return; }
  const c = chartColors();
  Chart.defaults.font.family = "Tajawal, sans-serif";

  // --- الإنجاز الأسبوعي (آخر 7 أيام) ---
  const weekLabels = [];
  const weekData = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(); d.setDate(d.getDate() - i);
    const key = toDateKey(d);
    weekLabels.push(AR_DAYS[d.getDay()].slice(0, 3));
    const dayTasks = state.statsRangeTasks.filter((t) => t.dateKey === key);
    const pct = dayTasks.length ? Math.round((dayTasks.filter((t) => t.completed).length / dayTasks.length) * 100) : 0;
    weekData.push(pct);
  }
  charts.weekly?.destroy();
  charts.weekly = new Chart($("#weeklyChart"), {
    type: "bar",
    data: { labels: weekLabels, datasets: [{ data: weekData, backgroundColor: "#6C5CE7", borderRadius: 8, maxBarThickness: 28 }] },
    options: {
      plugins: { legend: { display: false } },
      scales: {
        y: { min: 0, max: 100, grid: { color: c.grid }, ticks: { color: c.text, callback: (v) => v + "%" } },
        x: { grid: { display: false }, ticks: { color: c.text } },
      },
    },
  });

  // --- الإنجاز الشهري (كل أسبوع في الشهر الحالي) ---
  const now = new Date();
  const weeksInMonth = [[], [], [], [], []];
  state.statsRangeTasks
    .filter((t) => t.dateKey.startsWith(`${now.getFullYear()}-${pad(now.getMonth() + 1)}`))
    .forEach((t) => {
      const day = fromDateKey(t.dateKey).getDate();
      const weekIdx = Math.min(4, Math.floor((day - 1) / 7));
      weeksInMonth[weekIdx].push(t);
    });
  const monthData = weeksInMonth.map((wk) => (wk.length ? Math.round((wk.filter((t) => t.completed).length / wk.length) * 100) : 0));
  charts.monthly?.destroy();
  charts.monthly = new Chart($("#monthlyChart"), {
    type: "line",
    data: {
      labels: ["الأسبوع 1", "الأسبوع 2", "الأسبوع 3", "الأسبوع 4", "الأسبوع 5"],
      datasets: [{ data: monthData, borderColor: "#00D9C0", backgroundColor: "rgba(0,217,192,0.15)", fill: true, tension: 0.4, pointBackgroundColor: "#00D9C0" }],
    },
    options: {
      plugins: { legend: { display: false } },
      scales: {
        y: { min: 0, max: 100, grid: { color: c.grid }, ticks: { color: c.text, callback: (v) => v + "%" } },
        x: { grid: { display: false }, ticks: { color: c.text } },
      },
    },
  });

  // --- توزيع الأولويات ---
  const byPriority = { high: 0, medium: 0, low: 0 };
  state.statsRangeTasks.forEach((t) => { byPriority[t.priority] = (byPriority[t.priority] || 0) + 1; });
  charts.priority?.destroy();
  charts.priority = new Chart($("#priorityChart"), {
    type: "doughnut",
    data: {
      labels: ["عالية", "متوسطة", "منخفضة"],
      datasets: [{ data: [byPriority.high, byPriority.medium, byPriority.low], backgroundColor: ["#FF6B6B", "#FFB84D", "#00D9C0"], borderWidth: 0 }],
    },
    options: { plugins: { legend: { position: "bottom", labels: { color: c.text, usePointStyle: true } } }, cutout: "65%" },
  });

  // --- درجة الإنتاجية ---
  const totalW = state.statsRangeTasks.length;
  const doneW = state.statsRangeTasks.filter((t) => t.completed).length;
  const score = totalW ? Math.round((doneW / totalW) * 100) : 0;
  $("#productivityScore").textContent = score;
}

function watchStatsRange() {
  if (state.unsub.statsRange) state.unsub.statsRange();
  const end = new Date();
  const start = new Date(); start.setDate(start.getDate() - 30);
  state.unsub.statsRange = watchRangeTasks(state.user.uid, toDateKey(start), toDateKey(end), (tasks) => {
    state.statsRangeTasks = tasks;
    if (state.currentView === "stats") renderCharts();
  });
}

/* ==========================================================================
   11) الإعدادات: بحث/فلترة، سمة، خط، إشعارات
   ========================================================================== */
function initToolbar() {
  $("#searchInput").addEventListener("input", (e) => {
    state.filters.search = e.target.value.trim().toLowerCase();
    renderTasksView();
  });
  $$("#filterTabs button").forEach((b) => {
    b.addEventListener("click", () => {
      $$("#filterTabs button").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      state.filters.status = b.dataset.filter;
      renderTasksView();
    });
  });
}

function initSettingsUI() {
  $$("[data-theme-btn]").forEach((b) => b.addEventListener("click", () => applyTheme(b.dataset.themeBtn)));
  $$("[data-theme-opt]").forEach((b) => b.addEventListener("click", () => applyTheme(b.dataset.themeOpt)));
  $$("[data-font-opt]").forEach((b) => b.addEventListener("click", () => applyFontSize(b.dataset.fontOpt)));

  $("#taskReminderSwitch").checked = state.settings.taskReminder;
  $("#dailyReminderSwitch").checked = state.settings.dailyReminder;
  $("#taskReminderSwitch").addEventListener("change", (e) => {
    state.settings.taskReminder = e.target.checked;
    localStorage.setItem("dtm_notif_task", e.target.checked ? "1" : "0");
  });
  $("#dailyReminderSwitch").addEventListener("change", (e) => {
    state.settings.dailyReminder = e.target.checked;
    localStorage.setItem("dtm_notif_daily", e.target.checked ? "1" : "0");
  });

  $("#enableNotifBtn").addEventListener("click", async () => {
    if (!("Notification" in window)) { showToast("المتصفح لا يدعم الإشعارات", "error"); return; }
    const perm = await Notification.requestPermission();
    updateNotifStatus();
    if (perm === "granted") showToast("تم تفعيل الإشعارات بنجاح");
  });
  updateNotifStatus();
}

function updateNotifStatus() {
  const el = $("#notifPermStatus");
  if (!("Notification" in window)) { el.textContent = "غير مدعوم في هذا المتصفح"; return; }
  el.textContent = { granted: "مُفعّل ✅", denied: "مرفوض ❌", default: "غير مُفعّل بعد" }[Notification.permission];
}

/* ==========================================================================
   12) الإشعارات (تذكير المهام + التذكير اليومي)
   ========================================================================== */
function checkReminders() {
  if (Notification.permission !== "granted") return;
  const now = new Date();
  const nowKey = toDateKey(now);

  // تذكير قبل موعد المهمة بـ 10 دقائق
  if (state.settings.taskReminder && nowKey === toDateKey(state.today)) {
    state.todayTasks.forEach((t) => {
      if (t.completed || !t.dueTime) return;
      const [h, m] = t.dueTime.split(":").map(Number);
      const due = new Date(); due.setHours(h, m, 0, 0);
      const diffMin = (due - now) / 60000;
      const notifiedKey = `dtm_notified_${t.id}`;
      if (diffMin > 9 && diffMin <= 10 && !sessionStorage.getItem(notifiedKey)) {
        new Notification("⏰ تذكير بمهمة قريبة", { body: `${t.title} — خلال 10 دقائق`, icon: "icons/icon-192.png" });
        sessionStorage.setItem(notifiedKey, "1");
      }
    });
  }

  // تذكير يومي الساعة 9 صباحًا
  if (state.settings.dailyReminder && now.getHours() === 9 && now.getMinutes() === 0) {
    const key = `dtm_daily_notified_${nowKey}`;
    if (!sessionStorage.getItem(key)) {
      const pending = state.todayTasks.filter((t) => !t.completed).length;
      new Notification("☀️ صباح الإنتاجية", { body: `لديك ${pending} مهمة بانتظارك اليوم`, icon: "icons/icon-192.png" });
      sessionStorage.setItem(key, "1");
    }
  }
}
setInterval(checkReminders, 30000);

/* ==========================================================================
   13) النسخ الاحتياطي: تصدير JSON / PDF / Excel + استيراد
   ========================================================================== */
async function collectAllUserTasks() {
  // نستخدم نطاقًا واسعًا يغطي كل التاريخ المحتمل (سنة كاملة للخلف وللأمام) لأن Firestore
  // لا يدعم استعلام "بدون شرط" على collectionGroup بسهولة بدون فهرس مفتوح.
  return new Promise((resolve) => {
    const start = "0000-01-01";
    const end = "9999-12-31";
    const unsub = watchRangeTasks(state.user.uid, start, end, (tasks) => {
      unsub();
      resolve(tasks);
    });
  });
}

function groupByDate(tasks) {
  const grouped = {};
  tasks.forEach((t) => {
    grouped[t.dateKey] = grouped[t.dateKey] || [];
    grouped[t.dateKey].push({
      title: t.title, note: t.note, completed: t.completed, priority: t.priority, dueTime: t.dueTime,
    });
  });
  return grouped;
}

function downloadBlob(content, filename, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

async function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) return resolve();
    const s = document.createElement("script");
    s.src = src; s.onload = resolve; s.onerror = reject;
    document.head.appendChild(s);
  });
}

function initBackupUI() {
  $("#exportJsonBtn").addEventListener("click", async () => {
    showToast("جاري تجهيز الملف...");
    const tasks = await collectAllUserTasks();
    const data = { exportedAt: new Date().toISOString(), user: state.user.email, tasks: groupByDate(tasks) };
    downloadBlob(JSON.stringify(data, null, 2), `مهامي-${toDateKey(new Date())}.json`, "application/json");
    showToast("تم تصدير النسخة بصيغة JSON");
  });

  $("#exportPdfBtn").addEventListener("click", async () => {
    showToast("جاري تجهيز ملف PDF...");
    await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js");
    const tasks = await collectAllUserTasks();
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF();
    doc.setFontSize(16);
    doc.text("Daily Task Manager - Export", 14, 18);
    doc.setFontSize(10);
    let y = 30;
    const grouped = groupByDate(tasks);
    Object.keys(grouped).sort().forEach((date) => {
      if (y > 270) { doc.addPage(); y = 20; }
      doc.setFontSize(12); doc.text(date, 14, y); y += 6;
      doc.setFontSize(10);
      grouped[date].forEach((t) => {
        if (y > 280) { doc.addPage(); y = 20; }
        doc.text(`${t.completed ? "[x]" : "[ ]"} ${t.title} (${t.priority})`, 18, y);
        y += 6;
      });
      y += 4;
    });
    doc.save(`مهامي-${toDateKey(new Date())}.pdf`);
    showToast("تم تصدير النسخة بصيغة PDF");
  });

  $("#exportExcelBtn").addEventListener("click", async () => {
    showToast("جاري تجهيز ملف Excel...");
    await loadScript("https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js");
    const tasks = await collectAllUserTasks();
    const rows = tasks.map((t) => ({
      التاريخ: t.dateKey, العنوان: t.title, الملاحظات: t.note || "", الحالة: t.completed ? "مكتملة" : "قيد التنفيذ",
      الأولوية: priorityLabel(t.priority), الوقت: t.dueTime || "",
    }));
    const ws = window.XLSX.utils.json_to_sheet(rows);
    const wb = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(wb, ws, "المهام");
    window.XLSX.writeFile(wb, `مهامي-${toDateKey(new Date())}.xlsx`);
    showToast("تم تصدير النسخة بصيغة Excel");
  });

  $("#importBackupBtn").addEventListener("click", () => $("#importFileInput").click());
  $("#importFileInput").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      const grouped = data.tasks || data; // يدعم أيضًا ملف مصدَّر يدويًا بدون غلاف
      let count = 0;
      for (const dateKey of Object.keys(grouped)) {
        for (const t of grouped[dateKey]) {
          await addTask(state.user.uid, dateKey, t);
          count++;
        }
      }
      showToast(`تم استيراد ${count} مهمة بنجاح`);
    } catch (err) {
      showToast("ملف النسخة الاحتياطية غير صالح", "error");
    } finally {
      e.target.value = "";
    }
  });
}

/* ==========================================================================
   14) وضع عدم الاتصال (PWA)
   ========================================================================== */
function initOfflineBanner() {
  const banner = $("#offlineBanner");
  const update = () => banner.classList.toggle("show", !navigator.onLine);
  window.addEventListener("online", () => { update(); showToast("عاد الاتصال بالإنترنت، جاري المزامنة..."); });
  window.addEventListener("offline", update);
  update();
}

function registerServiceWorker() {
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("service-worker.js").catch(() => {
        /* فشل التسجيل لا يوقف عمل التطبيق الأساسي */
      });
    });
  }
}

/* ==========================================================================
   15) التنقل العام + بدء التطبيق
   ========================================================================== */
function initNavigation() {
  $$(".nav-item[data-view]").forEach((n) => n.addEventListener("click", () => switchView(n.dataset.view)));
  $$(".mobile-bottom-nav [data-view]").forEach((n) => n.addEventListener("click", () => switchView(n.dataset.view)));
  $$("[data-goto]").forEach((n) => n.addEventListener("click", () => switchView(n.dataset.goto)));
  $("#mobileMenuBtn").addEventListener("click", openSidebar);
  $("#sidebarBackdrop").addEventListener("click", closeSidebar);
}

function watchToday() {
  if (state.unsub.today) state.unsub.today();
  state.unsub.today = watchDayTasks(state.user.uid, toDateKey(state.today), (tasks) => {
    state.todayTasks = tasks;
    renderDashboard();
    renderTasksView();
  });
}

function onUserSignedIn(user) {
  state.user = user;
  renderUserUI(user);
  $("#authScreen").style.display = "none";
  $("#app").classList.add("ready");
  watchToday();
  watchStatsRange();
  initCalendar();
}

function onUserSignedOut() {
  state.user = null;
  Object.values(state.unsub).forEach((u) => u && u());
  $("#app").classList.remove("ready");
  $("#authScreen").style.display = "flex";
}

function init() {
  applyTheme(state.settings.theme);
  applyFontSize(state.settings.fontSize);

  initAuthUI();
  initNavigation();
  initToolbar();
  initTaskModal();
  initSettingsUI();
  initBackupUI();
  initOfflineBanner();
  registerServiceWorker();

  watchAuthState((user) => {
    $("#splash").classList.add("hidden");
    if (user) onUserSignedIn(user);
    else onUserSignedOut();
  });
}

document.addEventListener("DOMContentLoaded", init);
