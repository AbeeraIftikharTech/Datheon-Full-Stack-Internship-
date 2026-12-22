(() => {
  "use strict";
  const KEY = "taskManager.tasks.v1", THEME_KEY = "taskManager.theme";
  const STATUS = { todo: "To Do", progress: "In Progress", hold: "On Hold", done: "Completed" };
  const PRIORITY = { high: "High", medium: "Medium", low: "Low" };
  const CATEGORIES = ["Work", "Personal", "Study", "Health", "Other"];
  const CHEERS = ["Nice work!", "One down. Keep going!", "Done and dusted.", "Great progress!"];
  let view = "list", toastTimer, fx = null, refocus = null, calMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const expanded = new Set();
  const STREAK_KEY = "taskManager.streak", FOCUS_MIN = 25;
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const pad = (n) => String(n).padStart(2, "0");
  const dkey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const normalize = (t) => {
    const { completed, ...r } = t;
    return { id: uid(), category: "Other", priority: "medium", due: "", notes: "", tags: [], subtasks: [], pomodoros: 0,
      ...r, title: String(r.title || "Untitled"), status: STATUS[r.status] ? r.status : (completed ? "done" : "todo") };
  };

  let tasks = [], filter = "all", catFilter = "all", query = "", dragId = null, editingId = null;

  const $ = (id) => document.getElementById(id);
  const list = $("taskList"), input = $("taskInput"), errorEl = $("error"), emptyEl = $("empty");
  const dlg = $("editDialog");

  // ---- Storage ----
  function saveToLocalStorage() {
    try { localStorage.setItem(KEY, JSON.stringify(tasks)); }
    catch (e) { showError("Could not save: browser storage is full or blocked."); }
  }
  function loadFromLocalStorage() {
    try {
      const data = JSON.parse(localStorage.getItem(KEY) || "[]");
      if (!Array.isArray(data)) return [];
      // migrate older tasks (completed boolean -> status, add priority)
      return data.map(normalize);
    } catch (e) { return []; }
  }

  // ---- CRUD ----
  function addTask(f) {
    tasks.unshift({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), createdAt: Date.now(), ...f });
    commit(tasks[0].id);
  }
  function updateTask(id, changes) {
    const t = tasks.find((x) => x.id === id);
    const was = t && t.status;
    if (t) Object.assign(t, changes);
    if (t && changes.status === "done" && was !== "done") { burst(); recordCompletion(); toast(CHEERS[Math.random() * CHEERS.length | 0]); }
    commit();
  }
  function deleteTask(id, li) {
    const finish = () => {
      const i = tasks.findIndex((t) => t.id === id), removed = tasks[i];
      tasks.splice(i, 1); commit();
      toast("Task deleted", "Undo", () => { tasks.splice(i, 0, removed); commit(); });
    };
    li ? (li.classList.add("removing"), setTimeout(finish, 220)) : finish();
  }
  function commit(newId) { saveToLocalStorage(); render(newId); }

  // ---- Helpers ----
  const showError = (m) => { errorEl.textContent = m || ""; errorEl.hidden = !m; };
  function el(tag, props = {}, ...kids) {
    const n = Object.assign(document.createElement(tag), props);
    kids.forEach((k) => n.append(k));
    return n;
  }
  function fillSelect(sel, obj, withAll) {
    const entries = Array.isArray(obj) ? obj.map((v) => [v, v]) : Object.entries(obj);
    if (withAll) entries.unshift(["all", withAll]);
    sel.replaceChildren(...entries.map(([v, label]) => el("option", { value: v, textContent: label })));
  }
  const isOverdue = (t) => {
    if (!t.due || t.status === "done") return false;
    const today = new Date(); today.setHours(0, 0, 0, 0);
    return new Date(t.due + "T00:00:00") < today;
  };
  const fmtDate = (d) => new Date(d + "T00:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  const ICON_EDIT = '<svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
  const ICON_DEL = '<svg viewBox="0 0 24 24"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>';

  function dueLabel(t) {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const d = Math.round((new Date(t.due + "T00:00:00") - today) / 864e5);
    if (t.status !== "done") {
      if (d < 0) return "Overdue · " + fmtDate(t.due);
      if (d === 0) return "Due today";
      if (d === 1) return "Due tomorrow";
    }
    return "Due " + fmtDate(t.due);
  }
  const matchesFilter = (t, f = filter) => f === "all" || (f === "active" ? t.status !== "done" : t.status === f);
  function visibleTasks() {
    const q = query.trim().toLowerCase();
    return tasks.filter((t) =>
      (view !== "list" || matchesFilter(t)) &&
      (catFilter === "all" || t.category === catFilter) &&
      (!q || [t.title, t.notes, ...(t.tags || [])].join(" ").toLowerCase().includes(q)));
  }

  // ---- Render ----
  function buildItem(t, isNew) {
    const li = el("li", { className: `task st-${t.status}${isNew ? " enter" : ""}` });

    const handle = el("span", { className: "handle", textContent: "⋮⋮", title: "Drag to reorder", draggable: true });
    const check = el("input", { type: "checkbox", checked: t.status === "done" });
    check.setAttribute("aria-label", "Mark complete");
    check.addEventListener("change", () => updateTask(t.id, { status: check.checked ? "done" : "todo" }));

    const title = el("span", { className: "title", textContent: t.title });
    title.addEventListener("dblclick", () => startRename(t, title));

    const meta = el("div", { className: "meta" },
      el("span", { className: "chip", textContent: t.category }),
      el("span", { className: `chip pri-${t.priority}`, textContent: PRIORITY[t.priority] + " priority" }));
    if (t.due) meta.append(el("span", { className: "due" + (isOverdue(t) ? " overdue" : ""), textContent: dueLabel(t) }));
    (t.tags || []).forEach((g) => meta.append(el("span", { className: "chip tagc", textContent: "#" + g })));
    if (t.pomodoros) meta.append(el("span", { className: "chip", textContent: `${t.pomodoros} focus`, title: `${t.pomodoros} focus session${t.pomodoros === 1 ? "" : "s"}` }));
    const sub = t.subtasks || [], sd = sub.filter((s) => s.done).length;
    const tg = el("button", { className: "toggle", type: "button", textContent: `${expanded.has(t.id) ? "▾" : "▸"} ${sub.length ? `${sd}/${sub.length} subtasks` : "Details"}` });
    tg.addEventListener("click", () => { expanded.has(t.id) ? expanded.delete(t.id) : expanded.add(t.id); render(); });
    meta.append(tg);

    const status = el("select", { className: "status" });
    fillSelect(status, STATUS); status.value = t.status;
    status.setAttribute("aria-label", "Task status");
    status.addEventListener("change", () => updateTask(t.id, { status: status.value }));

    const edit = el("button", { className: "icon-btn", type: "button", title: "Edit task", innerHTML: ICON_EDIT });
    edit.setAttribute("aria-label", "Edit task"); edit.addEventListener("click", () => openEdit(t));
    const del = el("button", { className: "icon-btn del", type: "button", title: "Delete task", innerHTML: ICON_DEL });
    del.setAttribute("aria-label", "Delete task"); del.addEventListener("click", () => deleteTask(t.id, li));

    const body = el("div", { className: "body" }, title, meta);
    if (sub.length) body.append(el("div", { className: "mini" }, el("span", { style: `width:${(sd / sub.length) * 100}%` })));
    const fb = el("button", { className: "icon-btn", type: "button", title: "Start a 25-minute focus session", textContent: "Focus" });
    fb.setAttribute("aria-label", "Start focus timer"); fb.addEventListener("click", () => startFocus(t));
    li.append(handle, check, body, status, fb, edit, del);
    if (expanded.has(t.id)) li.append(buildDetails(t));

    handle.addEventListener("dragstart", (e) => {
      dragId = t.id; li.classList.add("dragging");
      e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", t.id);
      e.dataTransfer.setDragImage(li, 20, 20);
    });
    handle.addEventListener("dragend", () => { dragId = null; render(); });
    li.addEventListener("dragover", (e) => { if (dragId && dragId !== t.id) { e.preventDefault(); li.classList.add("drag-over"); } });
    li.addEventListener("dragleave", () => li.classList.remove("drag-over"));
    li.addEventListener("drop", (e) => {
      e.preventDefault();
      if (!dragId || dragId === t.id) return;
      const [moved] = tasks.splice(tasks.findIndex((x) => x.id === dragId), 1);
      tasks.splice(tasks.findIndex((x) => x.id === t.id), 0, moved);
      if (view === "board") moved.status = t.status;
      dragId = null; commit();
    });
    return li;
  }

  function startRename(t, titleEl) {
    const box = el("input", { className: "edit-input", value: t.title, maxLength: 120 });
    titleEl.replaceWith(box); box.focus(); box.select();
    let done = false;
    const finish = (save) => {
      if (done) return; done = true;
      const v = box.value.trim();
      save && v && v !== t.title ? updateTask(t.id, { title: v }) : render();
    };
    box.addEventListener("keydown", (e) => { if (e.key === "Enter") finish(true); if (e.key === "Escape") finish(false); });
    box.addEventListener("blur", () => finish(true));
  }

  function renderTabs() {
    const count = (k) => tasks.filter((t) => matchesFilter(t, k)).length;
    $("tabs").replaceChildren(...[["all", "All"], ["active", "Active"], ...Object.entries(STATUS)].map(([k, label]) => {
      const b = el("button", { className: "tab" + (filter === k ? " active" : ""), type: "button", textContent: label }, el("span", { textContent: count(k) }));
      b.addEventListener("click", () => { filter = k; render(); });
      return b;
    }));
  }

  function render(newId) {
    const vis = visibleTasks();
    list.hidden = view !== "list"; $("board").hidden = view !== "board"; $("calendar").hidden = view !== "cal"; $("tabs").hidden = view !== "list";
    document.querySelectorAll(".views button").forEach((b) => b.classList.toggle("active", b.dataset.v === view));
    if (view === "board") renderBoard(vis, newId);
    else if (view === "cal") renderCalendar(vis);
    else list.replaceChildren(...vis.map((t) => buildItem(t, t.id === newId)));
    greeting(); drawStreak();
    const total = tasks.length, done = tasks.filter((t) => t.status === "done").length;
    const pct = total ? Math.round((done / total) * 100) : 0;
    $("sTotal").textContent = total;
    $("sProgress").textContent = tasks.filter((t) => t.status === "progress").length;
    $("sDone").textContent = done;
    $("sOverdue").textContent = tasks.filter(isOverdue).length;
    $("barFill").style.width = pct + "%";
    $("pct").textContent = `${pct}% complete`;
    renderTabs();
    const none = !vis.length;
    emptyEl.hidden = !none;
    emptyEl.textContent = !total ? "No tasks yet. Add your first one above."
      : "No tasks match these filters.";
  }

  function renderBoard(vis, newId) {
    $("board").replaceChildren(...Object.entries(STATUS).map(([k, label]) => {
      const items = vis.filter((t) => t.status === k);
      const col = el("div", { className: "col st-" + k }, el("h3", { textContent: label }, el("span", { textContent: items.length })),
        el("ul", { className: "task-list" }, ...items.map((t) => buildItem(t, t.id === newId))));
      col.addEventListener("dragover", (e) => { if (dragId) { e.preventDefault(); col.classList.add("over"); } });
      col.addEventListener("dragleave", (e) => { if (!col.contains(e.relatedTarget)) col.classList.remove("over"); });
      col.addEventListener("drop", (e) => { e.preventDefault(); if (dragId) { const id = dragId; dragId = null; updateTask(id, { status: k }); } });
      return col;
    }));
  }

  function greeting() {
    const h = new Date().getHours(), part = h < 12 ? "morning" : h < 18 ? "afternoon" : "evening";
    const open = tasks.filter((t) => t.status !== "done").length, od = tasks.filter(isOverdue).length;
    const line = !tasks.length ? "Add a task to get started."
      : !open ? "All clear. Every task is done."
      : od ? `${od} overdue. Knock one out first.`
      : `${open} to go. You’ve got this.`;
    $("greet").textContent = `Good ${part}. ${line}`;
  }

  function toast(msg, label, fn) {
    const t = $("toast"); t.replaceChildren(el("span", { textContent: msg }));
    if (fn) { const b = el("button", { type: "button", textContent: label }); b.onclick = () => { fn(); t.hidden = true; }; t.append(b); }
    t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 4500);
  }

  function burst() {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const cv = $("confetti"), cx = cv.getContext("2d");
    cv.width = innerWidth; cv.height = innerHeight;
    const cols = ["#4F5BD5", "#16A34A", "#F59E0B", "#EC4899", "#38BDF8"];
    const ps = Array.from({ length: 80 }, () => ({ x: innerWidth / 2, y: innerHeight / 3, vx: (Math.random() - .5) * 16, vy: Math.random() * -12 - 2, s: 6 + Math.random() * 6, c: cols[Math.random() * 5 | 0], r: Math.random() * 6 }));
    let f = 0;
    (function step() {
      cx.clearRect(0, 0, cv.width, cv.height);
      ps.forEach((p) => { p.x += p.vx; p.y += p.vy; p.vy += .4; p.r += .2; cx.save(); cx.translate(p.x, p.y); cx.rotate(p.r); cx.fillStyle = p.c; cx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); cx.restore(); });
      ++f < 100 ? requestAnimationFrame(step) : cx.clearRect(0, 0, cv.width, cv.height);
    })();
  }

  function buildDetails(t) {
    t.subtasks = t.subtasks || [];
    const ul = el("ul", { className: "subs" }, ...t.subtasks.map((s) => {
      const cb = el("input", { type: "checkbox", checked: s.done });
      cb.addEventListener("change", () => { s.done = cb.checked; commit(); });
      const x = el("button", { className: "icon-btn", type: "button", textContent: "✕" });
      x.setAttribute("aria-label", "Remove subtask");
      x.addEventListener("click", () => { t.subtasks = t.subtasks.filter((z) => z !== s); commit(); });
      return el("li", { className: s.done ? "sdone" : "" }, cb, el("span", { textContent: s.text }), x);
    }));
    const inp = el("input", { type: "text", placeholder: "Add a subtask and press Enter", maxLength: 100 });
    inp.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && inp.value.trim()) { t.subtasks.push({ id: uid(), text: inp.value.trim(), done: false }); refocus = t.id; commit(); }
    });
    if (refocus === t.id) { refocus = null; queueMicrotask(() => inp.focus()); }
    const d = el("div", { className: "details" }, ul, inp);
    if (t.notes) d.append(el("p", { className: "notes", textContent: t.notes }));
    return d;
  }

  function renderCalendar(vis) {
    const y = calMonth.getFullYear(), m = calMonth.getMonth(), todayK = dkey(new Date());
    const nav = (label, step) => { const b = el("button", { type: "button", textContent: label }); b.addEventListener("click", () => { calMonth = new Date(y, m + step, 1); render(); }); return b; };
    const grid = el("div", { className: "cal-grid" });
    ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].forEach((d) => grid.append(el("div", { className: "dow", textContent: d })));
    for (let i = 0; i < new Date(y, m, 1).getDay(); i++) grid.append(el("div", { className: "day empty-day" }));
    for (let d = 1; d <= new Date(y, m + 1, 0).getDate(); d++) {
      const k = `${y}-${pad(m + 1)}-${pad(d)}`;
      const cell = el("div", { className: "day" + (k === todayK ? " today" : "") }, el("span", { className: "dn", textContent: d }));
      vis.filter((t) => t.due === k).forEach((t) => {
        const p = el("button", { className: `pill st-${t.status}`, type: "button", textContent: t.title, title: `${t.title} (${STATUS[t.status]})` });
        p.addEventListener("click", () => openEdit(t)); cell.append(p);
      });
      grid.append(cell);
    }
    $("calendar").replaceChildren(el("div", { className: "cal-head" }, nav("‹ Prev", -1),
      el("strong", { textContent: calMonth.toLocaleDateString(undefined, { month: "long", year: "numeric" }) }), nav("Next ›", 1)), grid);
  }

  // streak
  function readStreak() { try { return JSON.parse(localStorage.getItem(STREAK_KEY)) || {}; } catch (e) { return {}; } }
  function recordCompletion() {
    const s = readStreak(), today = dkey(new Date()), yd = new Date(); yd.setDate(yd.getDate() - 1);
    if (s.last === today) return;
    s.count = s.last === dkey(yd) ? (s.count || 0) + 1 : 1; s.last = today; s.best = Math.max(s.best || 0, s.count);
    try { localStorage.setItem(STREAK_KEY, JSON.stringify(s)); } catch (e) {}
  }
  function drawStreak() {
    const s = readStreak(), yd = new Date(); yd.setDate(yd.getDate() - 1);
    const live = s.last === dkey(new Date()) || s.last === dkey(yd) ? s.count || 0 : 0;
    $("streak").textContent = live ? `${live}-day streak` : "Finish a task to start a streak";
    $("streak").title = `Best streak: ${s.best || 0} day${s.best === 1 ? "" : "s"}`;
  }

  // focus timer
  function beep() {
    try { const a = new (window.AudioContext || window.webkitAudioContext)(), o = a.createOscillator(); o.connect(a.destination); o.frequency.value = 880; o.start(); o.stop(a.currentTime + .35); } catch (e) {}
  }
  function stopFocus() { if (fx) { clearInterval(fx.timer); fx = null; } $("focus").hidden = true; document.title = "Task Manager"; }
  function startFocus(t) {
    stopFocus();
    if (t.status === "todo") updateTask(t.id, { status: "progress" });
    fx = { id: t.id, left: FOCUS_MIN * 60, paused: false };
    const clock = el("span", { className: "clock" }), pause = el("button", { type: "button", textContent: "Pause" }), stop = el("button", { type: "button", textContent: "Stop" });
    const paint = () => { const s = `${pad(fx.left / 60 | 0)}:${pad(fx.left % 60)}`; clock.textContent = s; document.title = `${s} · Focus`; };
    pause.addEventListener("click", () => { fx.paused = !fx.paused; pause.textContent = fx.paused ? "Resume" : "Pause"; });
    stop.addEventListener("click", stopFocus);
    $("focus").replaceChildren(el("small", { textContent: "Focusing on" }), el("strong", { textContent: t.title }), clock, el("div", {}, pause, stop));
    $("focus").hidden = false; paint();
    fx.timer = setInterval(() => {
      if (fx.paused) return;
      if (--fx.left > 0) return paint();
      const id = fx.id; stopFocus(); beep();
      const k = tasks.find((x) => x.id === id);
      if (k) updateTask(id, { pomodoros: (k.pomodoros || 0) + 1 });
      toast("Focus session complete. Take a 5-minute break.");
    }, 1000);
  }

  // ---- Edit dialog ----
  function openEdit(t) {
    editingId = t.id;
    $("eTitle").value = t.title; $("eCategory").value = t.category;
    $("ePriority").value = t.priority; $("eStatus").value = t.status; $("eDue").value = t.due || "";
    $("eTags").value = (t.tags || []).join(", "); $("eNotes").value = t.notes || "";
    dlg.showModal(); $("eTitle").focus();
  }
  $("editForm").addEventListener("submit", () => {
    const title = $("eTitle").value.trim();
    if (!title) return;
    updateTask(editingId, { title, category: $("eCategory").value, priority: $("ePriority").value, status: $("eStatus").value, due: $("eDue").value,
      tags: $("eTags").value.split(",").map((s) => s.trim().replace(/^#/, "")).filter(Boolean).slice(0, 6), notes: $("eNotes").value.trim() });
  });
  $("eCancel").addEventListener("click", () => dlg.close());

  // ---- Add form & events ----
  function handleAdd() {
    const title = input.value.trim();
    if (!title) { showError("Enter a task title first."); input.focus(); return; }
    showError("");
    addTask({ title, category: $("categoryInput").value, priority: $("priorityInput").value, status: $("statusInput").value, due: $("dueInput").value });
    input.value = ""; $("dueInput").value = ""; input.focus();
  }
  $("addBtn").addEventListener("click", handleAdd);
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") handleAdd(); });
  input.addEventListener("input", () => showError(""));
  $("searchInput").addEventListener("input", (e) => { query = e.target.value; render(); });
  $("catFilter").addEventListener("change", (e) => { catFilter = e.target.value; render(); });
  $("clearBtn").addEventListener("click", () => { tasks = tasks.filter((t) => t.status !== "done"); commit(); });

  document.querySelectorAll(".views button").forEach((b) => b.addEventListener("click", () => { view = b.dataset.v; render(); }));
  $("exportBtn").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify({ version: 2, exportedAt: new Date().toISOString(), tasks, streak: readStreak() }, null, 2)], { type: "application/json" });
    const a = el("a", { href: URL.createObjectURL(blob), download: `tasks-backup-${dkey(new Date())}.json` });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast("Backup downloaded");
  });
  $("importBtn").addEventListener("click", () => $("importFile").click());
  $("importFile").addEventListener("change", (e) => {
    const file = e.target.files[0]; if (!file) return;
    const r = new FileReader();
    r.onload = () => {
      try {
        const d = JSON.parse(r.result), arr = Array.isArray(d) ? d : d.tasks;
        if (!Array.isArray(arr)) throw new Error("bad file");
        const have = new Set(tasks.map((t) => t.id));
        const add = arr.filter((t) => t && t.title).map(normalize).filter((t) => !have.has(t.id));
        tasks = [...add, ...tasks]; commit();
        toast(`Imported ${add.length} task${add.length === 1 ? "" : "s"}`);
      } catch (err) { toast("Import failed: not a valid backup file"); }
      e.target.value = "";
    };
    r.readAsText(file);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "/" && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); input.focus(); }
  });

  // ---- Theme ----
  function setTheme(t) {
    document.documentElement.dataset.theme = t;
    $("themeBtn").textContent = t === "dark" ? "Light mode" : "Dark mode";
    try { localStorage.setItem(THEME_KEY, t); } catch (e) {}
  }
  $("themeBtn").addEventListener("click", () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"));

  // ---- Init ----
  fillSelect($("categoryInput"), CATEGORIES); fillSelect($("eCategory"), CATEGORIES);
  fillSelect($("priorityInput"), PRIORITY); fillSelect($("ePriority"), PRIORITY); $("priorityInput").value = "medium";
  fillSelect($("statusInput"), STATUS); fillSelect($("eStatus"), STATUS);
  fillSelect($("catFilter"), CATEGORIES, "All categories");
  $("today").textContent = new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
  let saved = null; try { saved = localStorage.getItem(THEME_KEY); } catch (e) {}
  setTheme(saved || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  tasks = loadFromLocalStorage();
  render();
})();