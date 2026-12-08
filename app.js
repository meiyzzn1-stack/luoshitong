/* 漯食通 v2.4.7 · 纯前端，无后端，数据只存 localStorage；多班级 + 图片/手动/Excel 三种课表导入 + 创作者中心/建议反馈/打赏 */
'use strict';

var LS_KEY = 'luoshitong_v1';
var LS_CLASS_KEY = 'luoshitong_class';
var LS_LOCAL_CLASSES_KEY = 'luoshitong_local_classes';
var TT = null;          // 当前选中班级的课表数据
var DB = null;
var viewWeek = null;    // 课表当前查看的周次
var currentWeek = null;
var CLASSES = [];       // 仓库里的班级 (data/classes.json)
var LOCAL_CLASSES = []; // 本地导入的班级 [{id, name, data}]
var currentClassId = null;
var classLoadFailed = false; // 已选的班课表文件加载失败时为 true（这时才显示加载失败提示）

var $ = function (s) { return document.querySelector(s); };
var $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };

function uid() { return 'x' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36); }
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (m) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m];
  });
}
function pad(n) { return String(n).padStart(2, '0'); }
function fmtDate(d) { return (d.getMonth() + 1) + '月' + d.getDate() + '日'; }
function fmtDateTime(iso) {
  var d = new Date(iso);
  return fmtDate(d) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}
function relTime(iso) {
  var diff = new Date(iso) - Date.now();
  var abs = Math.abs(diff);
  var d = Math.floor(abs / 86400000);
  var h = Math.floor(abs % 86400000 / 3600000);
  var m = Math.floor(abs % 3600000 / 60000);
  if (diff < 0) return '已逾期' + (d > 0 ? d + '天' : (h > 0 ? h + '小时' : m + '分钟'));
  if (d > 0) return '还剩' + d + '天' + (h > 0 ? h + '小时' : '');
  if (h > 0) return '还剩' + h + '小时' + m + '分钟';
  return '还剩' + Math.max(m, 0) + '分钟';
}
function gpaOf(score) { return score >= 60 ? (score - 50) / 10 : 0; }

/* ---------- 数据 ---------- */
function defaultDB() {
  return {
    homework: [],
    grades: [],
    parcels: [],
    power: {
      balance: null, threshold: 20,
      log: [
        { id: 'pw1', date: '2026-10-07', kwh: 100, note: '购电' },
        { id: 'pw2', date: '2026-11-05', kwh: 80, note: '购电' },
        { id: 'pw3', date: '2026-11-28', kwh: 60, note: '购电' }
      ]
    },
    washLog: []
  };
}
function loadDB() {
  try {
    var raw = localStorage.getItem(LS_KEY);
    if (raw) { DB = JSON.parse(raw); if (!DB.power) DB.power = defaultDB().power; return; }
  } catch (e) { /* 损坏则重置 */ }
  DB = defaultDB();
  saveDB();
}
function saveDB() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(DB)); } catch (e) { /* 存储满则忽略 */ }
}

/* ---------- 周次 ---------- */
var WEEK1 = new Date(2026, 8, 7); // 2026-09-07 第 1 周
// 本校固定节次时间（导入新班级时默认沿用）
var DEFAULT_PERIODS = [
  { slot: 1, periods: [1, 2], label: '第一、二节', start: '08:20', end: '09:50' },
  { slot: 2, periods: [3, 4], label: '第三、四节', start: '10:10', end: '11:40' },
  { slot: 3, periods: [5, 6], label: '第五、六节', start: '14:40', end: '16:10' },
  { slot: 4, periods: [7, 8], label: '第七、八节', start: '16:20', end: '17:50' },
  { slot: 5, periods: [9, 10], label: '第九、十节', start: '18:40', end: '20:10' }
];
function periodOf(slot) {
  var found = null;
  DEFAULT_PERIODS.forEach(function (p) { if (p.slot === slot) found = p; });
  return found || DEFAULT_PERIODS[0];
}
function weekOf(date) {
  var d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.floor((d - WEEK1) / 86400000 / 7) + 1;
}
function weekDates(week) {
  var start = new Date(WEEK1.getTime() + (week - 1) * 7 * 86400000);
  var out = [];
  for (var i = 0; i < 7; i++) out.push(new Date(start.getTime() + i * 86400000));
  return out;
}
function coursesAt(weekday, slot) {
  return TT.courses.filter(function (c) { return c.weekday === weekday && c.slot === slot; });
}
function isActive(c, week) { return c.weeks.indexOf(week) !== -1; }
function courseNames() {
  var seen = {}, out = [];
  TT.courses.forEach(function (c) { if (!seen[c.name]) { seen[c.name] = 1; out.push(c.name); } });
  return out;
}

/* ---------- 多班级 ---------- */
function loadLocalClasses() {
  LOCAL_CLASSES = [];
  try {
    var raw = localStorage.getItem(LS_LOCAL_CLASSES_KEY);
    if (raw) { var arr = JSON.parse(raw); if (Array.isArray(arr)) LOCAL_CLASSES = arr; }
  } catch (e) { /* 损坏则清空 */ }
}
function saveLocalClasses() {
  try { localStorage.setItem(LS_LOCAL_CLASSES_KEY, JSON.stringify(LOCAL_CLASSES)); }
  catch (e) { alert('本地存储已满，保存失败'); }
}
function findClass(id) {
  var found = null;
  CLASSES.forEach(function (c) { if (c.id === id) found = { kind: 'repo', entry: c }; });
  LOCAL_CLASSES.forEach(function (c) { if (c.id === id) found = { kind: 'local', entry: c }; });
  return found;
}
function renderClassSelect() {
  var sel = $('#class-select');
  if (!sel) return;
  var html = '<option value="">请选择班级</option>';
  CLASSES.forEach(function (c) { html += '<option value="' + esc(c.id) + '">' + esc(c.name) + '</option>'; });
  LOCAL_CLASSES.forEach(function (c) { html += '<option value="' + esc(c.id) + '">' + esc(c.name) + '（本地）</option>'; });
  sel.innerHTML = html;
  sel.value = currentClassId || '';
}
/* 选班按钮：欢迎卡 / 课表提示卡里列出仓库班级和本地班级 */
function classPickButtonsHtml() {
  var html = '';
  CLASSES.forEach(function (c) { html += '<button class="btn" type="button" data-pick-class="' + esc(c.id) + '">' + esc(c.name) + '</button>'; });
  LOCAL_CLASSES.forEach(function (c) { html += '<button class="btn" type="button" data-pick-class="' + esc(c.id) + '">' + esc(c.name) + '（本地）</button>'; });
  return html;
}
function bindClassPickButtons(root) {
  if (!root || !root.querySelectorAll) return;
  Array.prototype.slice.call(root.querySelectorAll('[data-pick-class]')).forEach(function (b) {
    b.addEventListener('click', function () { loadClass(b.getAttribute('data-pick-class')); });
  });
  Array.prototype.slice.call(root.querySelectorAll('[data-goto-import]')).forEach(function (b) {
    b.addEventListener('click', function () { switchView('import'); });
  });
}
function clearClass() {
  // 回到未选班状态：不自动回落到任何班（删本地班、保存值失效时用）
  currentClassId = null;
  TT = null;
  classLoadFailed = false;
  try { localStorage.removeItem(LS_CLASS_KEY); } catch (e) { /* 忽略 */ }
  var sub = $('#brand-sub');
  if (sub) sub.textContent = '漯河食品工程职业大学';
  renderClassSelect();
  fillCourseSelects();
  renderAll();
}
function updateHeaderDate() {
  var now = new Date();
  currentWeek = weekOf(now);
  var wdNames = ['日', '一', '二', '三', '四', '五', '六'];
  $('#header-date').textContent = fmtDate(now) + ' 星期' + wdNames[now.getDay()] + ' · 第 ' + currentWeek + ' 周';
}
function afterClassLoaded() {
  classLoadFailed = false;
  if (TT.meta && TT.meta.week1Start) {
    var p = String(TT.meta.week1Start).split('-');
    if (p.length === 3) WEEK1 = new Date(+p[0], +p[1] - 1, +p[2]);
  }
  updateHeaderDate();
  viewWeek = currentWeek;
  var sub = $('#brand-sub');
  if (sub && TT.meta) sub.textContent = (TT.meta.school || '漯河食品工程职业大学') + ' · ' + (TT.meta.className || '');
  var sel = $('#class-select');
  if (sel) sel.value = currentClassId;
  fillCourseSelects();
  renderAll();
}
function loadClass(id) {
  var found = findClass(id);
  if (!found) return Promise.reject(new Error('class not found: ' + id));
  currentClassId = id;
  try { localStorage.setItem(LS_CLASS_KEY, id); } catch (e) { /* 忽略 */ }
  if (found.kind === 'local') {
    TT = found.entry.data;
    afterClassLoaded();
    return Promise.resolve();
  }
  return fetch('data/' + found.entry.file)
    .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
    .then(function (data) { TT = data; afterClassLoaded(); })
    .catch(function (e) { classLoadFailed = true; throw e; });
}

/* ---------- 弹窗 ---------- */
function showModal(html) {
  var root = $('#modal-root');
  root.innerHTML = '<div class="modal-overlay" id="modal-overlay"><div class="modal">' + html + '</div></div>';
  $('#modal-overlay').addEventListener('click', function (e) {
    if (e.target.id === 'modal-overlay') closeModal();
  });
}
function closeModal() { $('#modal-root').innerHTML = ''; }
function courseModal(c, week) {
  var weeks = c.weeksLabel || c.weeks.join('、');
  showModal(
    '<h3>' + esc(c.name) + '</h3>' +
    '<p class="muted">' + esc(c.teacher || '—') + ' · ' + esc(c.room || '无固定教室') + '</p>' +
    '<p>星期' + '一二三四五六日'[c.weekday - 1] + ' · 第' + c.periods[0] + '–' + c.periods[1] + '节<br>' +
    c.start + '–' + c.end + '</p>' +
    '<p>周次：' + esc(weeks) + '<br>' +
    (isActive(c, week) ? '<span class="pill">本周有课</span>' : '<span class="pill">本周不上</span>') + '</p>' +
    '<button class="btn btn-primary" onclick="closeModal()">知道了</button>'
  );
}

/* ---------- 今日 ---------- */
function renderToday() {
  var el = $('#today-body');
  var pending0 = DB.homework.filter(function (h) { return !h.done; }).length;
  var badge0 = $('#badge-hw');
  if (pending0 > 0) { badge0.hidden = false; badge0.textContent = pending0; }
  else { badge0.hidden = true; }
  if (!TT) {
    if (classLoadFailed) {
      el.innerHTML = '<div class="card"><p class="muted">课表数据加载失败：请用本地服务器打开（python3 -m http.server），不要直接双击文件。</p></div>';
      return;
    }
    el.innerHTML =
      '<div class="card"><div class="today-hero">👋 欢迎来到漯食通</div>' +
      '<p class="muted">课表按班级来，先选你的班；作业、成绩、取件码这些记在你自己手机上，不上传。</p>' +
      '<div class="btn-row">' + classPickButtonsHtml() +
      '<button class="btn btn-primary" type="button" data-goto-import>📥 导入我的课表</button></div></div>' +
      '<div class="card"><p class="muted">还没你的班？去「导入」页用图片、手动或 Excel 三种方式加课表。</p></div>';
    bindClassPickButtons(el);
    return;
  }
  var now = new Date();
  var wd = now.getDay() === 0 ? 7 : now.getDay(); // 1=周一
  var week = currentWeek;
  var todayCourses = [];
  TT.periods.forEach(function (p) {
    coursesAt(wd, p.slot).forEach(function (c) {
      if (isActive(c, week)) todayCourses.push({ c: c, p: p });
    });
  });
  todayCourses.sort(function (a, b) { return a.p.slot - b.p.slot; });

  var nowMin = now.getHours() * 60 + now.getMinutes();
  var toMin = function (t) { var a = t.split(':'); return (+a[0]) * 60 + (+a[1]); };
  var nextHtml = '';
  var next = null, current = null;
  todayCourses.forEach(function (it) {
    var s = toMin(it.p.start), e = toMin(it.p.end);
    if (nowMin >= s && nowMin < e) current = it;
    else if (nowMin < s && !next) next = it;
  });
  if (current) {
    nextHtml = '<div class="card"><span class="countdown">正在上：' + esc(current.c.name) + ' · 还剩 ' +
      (toMin(current.p.end) - nowMin) + ' 分钟下课</span></div>';
  } else if (next) {
    nextHtml = '<div class="card"><span class="countdown">下一节：' + esc(next.c.name) + ' ' + next.p.start +
      ' · 还有 ' + (toMin(next.p.start) - nowMin) + ' 分钟</span></div>';
  } else if (todayCourses.length) {
    nextHtml = '<div class="card"><span class="countdown">今天的课都上完啦 🎉</span></div>';
  }

  var pending = DB.homework.filter(function (h) { return !h.done; }).length;
  var rows = todayCourses.map(function (it) {
    var s = toMin(it.p.start), e = toMin(it.p.end);
    var cls = nowMin >= e ? ' done' : (nowMin >= s && nowMin < e ? ' now' : '');
    return '<div class="class-row' + cls + '">' +
      '<div class="time">' + it.p.start + '–' + it.p.end + '</div>' +
      '<div class="info"><div>' + esc(it.c.name) + '</div>' +
      '<div class="room">' + esc(it.c.teacher || '') + (it.c.teacher ? ' · ' : '') + esc(it.c.roomShort || it.c.room || '') + '</div></div>' +
      '<div class="room">第' + it.p.periods[0] + '–' + it.p.periods[1] + '节</div></div>';
  }).join('');

  el.innerHTML =
    '<div class="card"><div class="today-hero">今天 · ' + fmtDate(now) + ' 星期' + '日一二三四五六'[now.getDay()] + '</div>' +
    '<div class="muted">第 ' + week + ' 周 · ' + (todayCourses.length ? '今天 ' + todayCourses.length + ' 节课' : '今天没课') +
    ' · 待交作业 ' + pending + ' 项</div></div>' +
    nextHtml +
    '<div class="card"><h2>今天的课</h2>' +
    (rows || '<div class="empty">今天没有课，好好休息～</div>') + '</div>' +
    (pending ? '<div class="card"><span class="pill">待交作业 ' + pending + ' 项</span> <span class="muted">去「作业」页查看截止时间</span></div>' : '');
}

/* ---------- 课表 ---------- */
function renderSchedule() {
  var grid = $('#schedule-grid');
  if (!TT) {
    if (classLoadFailed) {
      grid.innerHTML = '<div class="card"><p class="muted">课表数据加载失败：请用本地服务器打开（python3 -m http.server），不要直接双击文件。</p></div>';
    } else {
      grid.innerHTML = '<div class="card"><h2>先选班级</h2>' +
        '<p class="muted">课表按班级来，先选你的班，或者去导入页加课表。</p>' +
        '<div class="btn-row">' + classPickButtonsHtml() +
        '<button class="btn btn-primary" type="button" data-goto-import>📥 导入我的课表</button></div></div>';
      bindClassPickButtons(grid);
    }
    return;
  }
  var week = viewWeek;
  var dates = weekDates(week);
  var today = new Date();
  var todayWd = today.getDay() === 0 ? 7 : today.getDay();

  $('#week-title').textContent = '第 ' + week + ' 周' + (week === currentWeek ? '（本周）' : '');
  $('#week-range').textContent = fmtDate(dates[0]) + ' – ' + fmtDate(dates[6]);

  var html = '<div class="grid-head"></div>';
  dates.forEach(function (d, i) {
    html += '<div class="grid-head' + (week === currentWeek && (i + 1) === todayWd ? ' today-col' : '') + '">' +
      '周' + '一二三四五六日'[i] + '<small>' + fmtDate(d) + '</small></div>';
  });
  TT.periods.forEach(function (p) {
    html += '<div class="grid-slot"><b>第' + p.periods[0] + '–' + p.periods[1] + '节</b>' + p.start + '<br>' + p.end + '</div>';
    for (var wd = 1; wd <= 7; wd++) {
      var list = coursesAt(wd, p.slot).filter(function (c) { return isActive(c, week); });
      if (!list.length) { html += '<div class="grid-cell empty-cell"></div>'; continue; }
      var cell = list.map(function (c) {
        return '<div data-course="' + c.id + '">' +
          '<div class="cname">' + esc(c.name) + '</div>' +
          '<div class="cmeta">' + esc(c.roomShort || c.room || '') + (c.teacher ? ' · ' + esc(c.teacher) : '') + '</div></div>';
      }).join('');
      html += '<div class="grid-cell">' + cell + '</div>';
    }
  });
  grid.innerHTML = html;
  $$('#schedule-grid [data-course]').forEach(function (el) {
    el.addEventListener('click', function () {
      var c = null;
      TT.courses.forEach(function (x) { if (x.id === el.getAttribute('data-course')) c = x; });
      if (c) courseModal(c, viewWeek);
    });
  });
}

/* ---------- 作业 ---------- */
function renderHomework() {
  var list = $('#hw-list');
  var items = DB.homework.slice().sort(function (a, b) { return new Date(a.deadline) - new Date(b.deadline); });
  if (!items.length) {
    list.innerHTML = '<div class="card"><div class="empty">还没有作业记录，去上面记一笔吧～</div></div>';
    return;
  }
  list.innerHTML = items.map(function (h) {
    var overdue = !h.done && new Date(h.deadline) < Date.now();
    var pill = h.done ? '<span class="pill done">已交 ✓</span>'
      : overdue ? '<span class="pill overdue">已逾期</span>'
      : '<span class="pill">未交</span>';
    return '<div class="item"><div class="item-top"><div class="item-title">' + esc(h.title) + '</div>' + pill + '</div>' +
      '<div class="item-sub">' + esc(h.course) + ' · 截止 ' + fmtDateTime(h.deadline) +
      ' · <span class="' + (overdue ? 'overdue-text' : '') + '">' + (h.done ? '已完成' : relTime(h.deadline)) + '</span></div>' +
      '<div class="item-actions">' +
      '<button class="btn" data-hw-toggle="' + h.id + '">' + (h.done ? '改回未交' : '标记已交') + '</button>' +
      '<button class="btn btn-danger" data-hw-del="' + h.id + '">删除</button></div></div>';
  }).join('');
  $$('[data-hw-toggle]').forEach(function (b) {
    b.addEventListener('click', function () {
      DB.homework.forEach(function (h) { if (h.id === b.getAttribute('data-hw-toggle')) h.done = !h.done; });
      saveDB(); renderHomework(); renderToday();
    });
  });
  $$('[data-hw-del]').forEach(function (b) {
    b.addEventListener('click', function () {
      if (!confirm('确定删除这条作业吗？')) return;
      DB.homework = DB.homework.filter(function (h) { return h.id !== b.getAttribute('data-hw-del'); });
      saveDB(); renderHomework(); renderToday();
    });
  });
}

/* ---------- 成绩 ---------- */
function renderGrades() {
  var stats = $('#grade-stats');
  var list = $('#grade-list');
  if (!DB.grades.length) {
    stats.innerHTML = '<div class="empty">还没有成绩记录</div>';
    list.innerHTML = '';
    return;
  }
  var totCredit = 0, totScore = 0, totGpa = 0;
  DB.grades.forEach(function (g) {
    totCredit += g.credit; totScore += g.score * g.credit; totGpa += gpaOf(g.score) * g.credit;
  });
  var avg = totScore / totCredit, gpa = totGpa / totCredit;
  stats.innerHTML = '<div class="stats-grid">' +
    '<div><div class="num">' + avg.toFixed(1) + '</div><div class="lbl">加权均分</div></div>' +
    '<div><div class="num">' + totCredit + '</div><div class="lbl">总学分</div></div>' +
    '<div><div class="num">' + gpa.toFixed(2) + '</div><div class="lbl">绩点（估算）</div></div></div>';
  list.innerHTML = DB.grades.map(function (g) {
    return '<div class="item"><div class="item-top"><div class="item-title">' + esc(g.course) + '</div>' +
      '<span class="pill">' + g.score + ' 分</span></div>' +
      '<div class="item-sub">学分 ' + g.credit + ' · 绩点约 ' + gpaOf(g.score).toFixed(1) + '</div>' +
      '<div class="item-actions"><button class="btn btn-danger" data-grade-del="' + g.id + '">删除</button></div></div>';
  }).join('');
  $$('[data-grade-del]').forEach(function (b) {
    b.addEventListener('click', function () {
      if (!confirm('确定删除这门成绩吗？')) return;
      DB.grades = DB.grades.filter(function (g) { return g.id !== b.getAttribute('data-grade-del'); });
      saveDB(); renderGrades();
    });
  });
}

/* ---------- 快递 ---------- */
function renderParcels() {
  var host = $('#view-parcels');
  var old = $('#parcel-list');
  if (old) old.remove();
  var card = document.createElement('div');
  card.className = 'card';
  card.id = 'parcel-list';
  var items = DB.parcels;
  var html = '<h2>📦 快递取件码</h2>' +
    '<form id="parcel-form" class="form-inline">' +
    '<select id="parcel-company"><option>菜鸟驿站</option><option>京东</option><option>顺丰</option><option>拼多多</option><option>申通</option><option>圆通</option><option>中通</option><option>韵达</option><option>极兔</option><option>其他</option></select>' +
    '<input id="parcel-code" type="text" placeholder="取件码，如 3-1-1234" required>' +
    '<input id="parcel-station" type="text" placeholder="驿站（可选）">' +
    '<button class="btn btn-primary" type="submit">＋ 记下来</button></form>';
  if (!items.length) {
    html += '<div class="empty">还没有快递，到驿站前先把取件码记下来。</div>';
  } else {
    html += items.map(function (p) {
      return '<div class="item"><div class="item-top"><div class="item-title">' + esc(p.company) + '</div>' +
        '<span class="pill">' + esc(p.code) + '</span></div>' +
        (p.station ? '<div class="item-sub">' + esc(p.station) + '</div>' : '') +
        '<div class="item-actions"><button class="btn" data-parcel-show="' + p.id + '">放大取件码</button>' +
        '<button class="btn btn-danger" data-parcel-del="' + p.id + '">已取走</button></div></div>';
    }).join('');
  }
  card.innerHTML = html;
  host.appendChild(card);
  $('#parcel-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var code = $('#parcel-code').value.trim();
    if (!code) return;
    DB.parcels.push({ id: uid(), company: $('#parcel-company').value, code: code, station: $('#parcel-station').value.trim() });
    saveDB(); renderParcels();
  });
  $$('[data-parcel-show]').forEach(function (b) {
    b.addEventListener('click', function () {
      var p = null;
      DB.parcels.forEach(function (x) { if (x.id === b.getAttribute('data-parcel-show')) p = x; });
      if (p) showModal('<h3>' + esc(p.company) + '</h3><div class="big-code">' + esc(p.code) + '</div>' +
        '<p class="muted">' + esc(p.station || '到驿站出示此码取件') + '</p>' +
        '<button class="btn btn-primary" onclick="closeModal()">收起</button>');
    });
  });
  $$('[data-parcel-del]').forEach(function (b) {
    b.addEventListener('click', function () {
      DB.parcels = DB.parcels.filter(function (p) { return p.id !== b.getAttribute('data-parcel-del'); });
      saveDB(); renderParcels();
    });
  });
}

/* ---------- 生活：电费 ---------- */
function renderPower() {
  var card = $('#power-card');
  var pw = DB.power;
  var total = pw.log.reduce(function (s, r) { return s + (+r.kwh || 0); }, 0);
  var byMonth = {};
  pw.log.forEach(function (r) {
    var m = r.date.slice(0, 7);
    byMonth[m] = (byMonth[m] || 0) + (+r.kwh || 0);
  });
  var months = Object.keys(byMonth).sort().map(function (m) { return m + ' ' + byMonth[m] + '度'; }).join(' · ');
  var warn = (pw.balance != null && pw.balance < pw.threshold)
    ? '<div class="warn">⚠️ 余额 ' + pw.balance + ' 度，低于提醒线 ' + pw.threshold + ' 度，记得去金雀充点电。</div>' : '';
  card.innerHTML = '<h2>⚡ 金雀电费</h2>' +
    '<p class="muted">宿舍电费走「金雀智能充电物联平台」App / 扫码充电。本站不接它的数据，余额和购电记录自己填。</p>' +
    '<div class="power-balance"><span class="muted">当前余额</span><span class="big accent">' +
    (pw.balance == null ? '未设置' : pw.balance + ' 度') + '</span>' +
    '<input id="power-balance" type="number" min="0" step="1" placeholder="输入余额（度）" style="max-width:150px">' +
    '<button class="btn btn-small" id="power-balance-save">保存余额</button></div>' +
    '<div class="power-balance" style="margin-top:8px"><span class="muted">低余额提醒线</span>' +
    '<input id="power-threshold" type="number" min="0" step="5" value="' + pw.threshold + '" style="max-width:90px">' +
    '<span class="muted">度</span><button class="btn btn-small" id="power-threshold-save">保存</button></div>' +
    warn +
    '<p class="muted">累计购电 ' + total + ' 度' + (months ? '（' + months + '）' : '') + '</p>' +
    '<form id="power-form" class="form-inline">' +
    '<input id="power-date" type="date" required>' +
    '<input id="power-kwh" type="number" min="1" step="1" placeholder="度数，如 60" required>' +
    '<button class="btn btn-primary" type="submit">＋ 记一笔购电</button></form>' +
    '<div>' + pw.log.slice().sort(function (a, b) { return b.date.localeCompare(a.date); }).map(function (r) {
      return '<div class="log-row"><span>' + esc(r.date) + ' · ' + esc(r.note || '购电') + '</span><span><b>' + r.kwh + ' 度</b> ' +
        '<button class="btn btn-small" data-power-del="' + r.id + '">删除</button></span></div>';
    }).join('') + '</div>';
  $('#power-balance-save').addEventListener('click', function () {
    var v = parseFloat($('#power-balance').value);
    if (isNaN(v) || v < 0) { alert('请输入正确的余额度数'); return; }
    pw.balance = v; saveDB(); renderPower();
  });
  $('#power-threshold-save').addEventListener('click', function () {
    var v = parseFloat($('#power-threshold').value);
    if (isNaN(v) || v < 0) { alert('请输入正确的提醒额度'); return; }
    pw.threshold = v; saveDB(); renderPower();
  });
  $('#power-form').addEventListener('submit', function (e) {
    e.preventDefault();
    pw.log.push({ id: uid(), date: $('#power-date').value, kwh: parseFloat($('#power-kwh').value), note: '购电' });
    saveDB(); renderPower();
  });
  $$('[data-power-del]').forEach(function (b) {
    b.addEventListener('click', function () {
      pw.log = pw.log.filter(function (r) { return r.id !== b.getAttribute('data-power-del'); });
      saveDB(); renderPower();
    });
  });
}

/* ---------- 生活：洗衣记录 ---------- */
function renderWash() {
  var list = $('#wash-list');
  if (!DB.washLog.length) { list.innerHTML = '<div class="empty">还没有洗衣记录。</div>'; return; }
  list.innerHTML = DB.washLog.slice().sort(function (a, b) { return b.date.localeCompare(a.date); }).map(function (w) {
    return '<div class="log-row"><span>' + esc(w.date) + ' · ' + esc(w.type) + (w.note ? ' · ' + esc(w.note) : '') + '</span>' +
      '<button class="btn btn-small" data-wash-del="' + w.id + '">删除</button></div>';
  }).join('');
  $$('[data-wash-del]').forEach(function (b) {
    b.addEventListener('click', function () {
      DB.washLog = DB.washLog.filter(function (w) { return w.id !== b.getAttribute('data-wash-del'); });
      saveDB(); renderWash();
    });
  });
}

/* ---------- 洗衣：海乐实时状态 ---------- */
/* 直接从访问者手机调海乐公开只读接口（不经过服务器/Vercel 代理：
   机房 IP 会被海乐防火墙拦，手机流量/校园网直连实测是通的）。
   教训（2026-12-07 诊断页）：点查询按钮必须立刻变“查询中…”并禁用；
   结果出现后立即滚到用户眼前；接口调用 15 秒超时，失败要当场说清原因。 */
var HAIER_BASE = 'https://yshz-user.haier-ioc.com';
var LS_LAUNDRY_POINT = 'luoshitong_laundry_point';
var LS_LAUNDRY_POINTS = 'luoshitong_laundry_points';
var HAIER_TIMEOUT_MS = 15000;      // 接口超时
var HAIER_REFRESH_MS = 60000;      // 自动刷新间隔
var laundryPoints = [];            // nearPosition 返回的点位 [{id, name, idleCount, categoryCodeList}]
var laundryPointId = null;         // 未选时为 null：新访客不默认任何楼层
var laundryTimer = null;
var laundryBusy = false;

function friendlyHaierError(e) {
  var m = (e && e.message) || String(e || '未知错误');
  if (/超时/.test(m)) return '请求超时（15 秒没回应），可能是校园网慢，换手机流量试试';
  if (/HTTP \d+/.test(m)) return '海乐服务器拒绝了请求（' + m + '），换手机流量试试';
  if (/Failed to fetch|NetworkError|Network request failed/i.test(m)) return '网络不通（这台设备调不通海乐接口），换手机流量试试';
  return m;
}
function haierFetch(path, body) {
  var ctrl = new AbortController();
  var timer = setTimeout(function () { ctrl.abort(); }, HAIER_TIMEOUT_MS);
  return fetch(HAIER_BASE + '/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: ctrl.signal
  }).then(function (r) {
    clearTimeout(timer);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }).catch(function (e) {
    clearTimeout(timer);
    if (e && e.name === 'AbortError') throw new Error('请求超时（15 秒没回应）');
    throw e;
  });
}
/* 楼栋分组：去掉名字末尾的楼层部分（容忍 1楼 / 2F / 三F / 一层等混用，
   同一栋楼的不同写法分到同一组）。
   “20号楼一层”→“20号楼”，“12号楼三F”→“12号楼”，“漯河食品15号楼1F”→“漯河食品15号楼”。
   没有楼层后缀的名字（如校外点位“五里岗4组184号”）用全名自成一组。 */
function laundryGroupOf(name) {
  var n = String(name || '').trim();
  if (!n) return '其他';
  var m = n.match(/^(.*?)(?:\d+\s*[fF]|[一二三四五六七八九十百]+\s*[fF]|\d+\s*楼|[一二三四五六七八九十百]+\s*楼|\d+\s*层|[一二三四五六七八九十百]+\s*层)$/);
  if (m) {
    var g = m[1].replace(/\s+$/, '');
    return g || '其他'; // 名字本身就是楼层（如“1F”），没剩楼栋部分
  }
  return n;
}
function readLaundryCache() {
  try {
    var raw = localStorage.getItem(LS_LAUNDRY_POINTS);
    if (!raw) return null;
    var cached = JSON.parse(raw);
    if (cached && Array.isArray(cached.items) && cached.items.length) return cached.items;
  } catch (e) { /* 损坏则当无缓存 */ }
  return null;
}
function loadLaundryPoints() {
  return haierFetch('position/nearPosition', { lng: 113.98402, lat: 33.63332, page: 1, pageSize: 100 })
    .then(function (j) {
      if (!j || j.code !== 0 || !j.data || !Array.isArray(j.data.items)) {
        throw new Error('接口返回异常（code ' + (j && j.code) + '）');
      }
      laundryPoints = j.data.items;
      try { localStorage.setItem(LS_LAUNDRY_POINTS, JSON.stringify({ ts: Date.now(), items: laundryPoints })); } catch (e) { /* 忽略 */ }
      return { ok: true, stale: false };
    })
    .catch(function (e) {
      var cached = readLaundryCache();
      if (cached) { laundryPoints = cached; return { ok: true, stale: true, error: e }; }
      return { ok: false, stale: false, error: e };
    });
}
function renderLaundryPoints() {
  var sel = $('#laundry-point');
  if (!sel) return;
  if (!laundryPoints.length) {
    sel.innerHTML = '<option value="">请选择楼栋楼层</option>';
    sel.value = '';
    return;
  }
  var groups = {}, order = [];
  laundryPoints.forEach(function (p) {
    var g = laundryGroupOf(p.name);
    if (!groups[g]) { groups[g] = []; order.push(g); }
    groups[g].push(p);
  });
  var html = '<option value="">请选择楼栋楼层</option>';
  order.forEach(function (g) {
    html += '<optgroup label="' + esc(g) + '">';
    groups[g].forEach(function (p) {
      html += '<option value="' + p.id + '"' + (p.id === laundryPointId ? ' selected' : '') + '>' +
        esc(p.name) + (p.idleCount != null ? '（空闲 ' + p.idleCount + ' 台）' : '') + '</option>';
    });
    html += '</optgroup>';
  });
  sel.innerHTML = html;
  sel.value = laundryPointId ? String(laundryPointId) : '';
}
function currentLaundryPoint() {
  var found = null;
  laundryPoints.forEach(function (p) { if (p.id === laundryPointId) found = p; });
  return found || { id: laundryPointId, name: '点位 ' + laundryPointId, idleCount: null };
}
function laundryStateOf(d) {
  if (d.state === 1) return { label: '空闲', cls: 'done' };
  if (d.state === 3) return { label: '故障', cls: 'overdue' };
  if (d.state === 2) {
    if (d.enableReserve && d.reserveState === 1) return { label: '运行中 · 可预约', cls: '' };
    if (d.enableReserve) return { label: '运行中 · 已被约', cls: '' };
    return { label: '运行中', cls: '' };
  }
  return { label: '未知', cls: '' };
}
function laundryTypeOf(name) {
  var n = String(name || '');
  if (/洗鞋/.test(n)) return '洗鞋机';
  if (/烘干|洗烘|烘衣/.test(n)) return '烘干机';
  if (/饮水/.test(n)) return '饮水机';
  if (/淋浴/.test(n)) return '淋浴';
  if (/吹风/.test(n)) return '吹风机';
  return '洗衣机';
}
function laundryRemainMin(finishTime) {
  if (!finishTime) return null;
  var t = new Date(String(finishTime).replace(' ', 'T'));
  if (isNaN(t.getTime())) return null;
  return Math.max(0, Math.round((t - Date.now()) / 60000));
}
function renderLaundryDevices(items, point) {
  var box = $('#laundry-result');
  if (!box) return;
  if (!items.length) {
    box.innerHTML = '<div class="card"><div class="empty">这个点位下没有设备。</div></div>';
    return;
  }
  var other = [];
  var html = '<div class="card"><h2>' + esc(point.name) + ' · 共 ' + items.length + ' 台</h2>' +
    (point.idleCount != null ? '<p class="muted">点位空闲 ' + point.idleCount + ' 台（列表数据）</p>' : '');
  items.forEach(function (d) {
    var st = laundryStateOf(d);
    var type = laundryTypeOf(d.name);
    var remain = (d.state === 2) ? laundryRemainMin(d.finishTime) : null;
    var sub = type;
    if (remain != null) sub += ' · 预计 ' + esc(d.finishTime) + ' 完成，还剩约 ' + remain + ' 分钟';
    else if (d.state === 2 && d.finishTime) sub += ' · 预计 ' + esc(d.finishTime) + ' 完成';
    if (/饮水|淋浴|吹风/.test(d.name || '')) other.push(d.name);
    html += '<div class="item"><div class="item-top"><div class="item-title">' + esc(d.name || ('设备 ' + d.deviceId)) + '</div>' +
      '<span class="pill' + (st.cls ? ' ' + st.cls : '') + '">' + st.label + '</span></div>' +
      '<div class="item-sub">' + esc(sub) + '</div></div>';
  });
  html += '</div>';
  if (other.length) {
    html += '<div class="card"><p class="muted">💡 这里还有：' + esc(other.join('、')) + '（也在同一接口里返回，状态同上）</p></div>';
  }
  box.innerHTML = html;
}
function scrollLaundryResult() {
  var box = $('#laundry-result');
  if (box && box.scrollIntoView) box.scrollIntoView();
}
function setLaundryBusy(busy) {
  var pairs = [['#laundry-refresh', '🔄 查一下'], ['#laundry-point-go', '查这个点位']];
  pairs.forEach(function (pair) {
    var btn = $(pair[0]);
    if (!btn) return;
    btn.disabled = busy;
    btn.textContent = busy ? '查询中…' : pair[1];
  });
}
function refreshLaundryDevices(scroll) {
  if (laundryBusy) return Promise.resolve();
  var status = $('#laundry-status');
  if (!laundryPointId) {
    // 没选过楼栋楼层：不发起查询
    status.className = 'status-line';
    status.textContent = '先选你的楼栋楼层，再点「查一下」。';
    return Promise.resolve();
  }
  var point = currentLaundryPoint();
  laundryBusy = true;
  setLaundryBusy(true);
  status.className = 'status-line';
  status.textContent = '正在查 ' + point.name + '…';
  return haierFetch('position/deviceDetailPage', { positionId: point.id, page: 1, pageSize: 100 })
    .then(function (j) {
      if (!j || j.code !== 0 || !j.data || !Array.isArray(j.data.items)) {
        throw new Error('接口返回异常（code ' + (j && j.code) + '）');
      }
      renderLaundryDevices(j.data.items, point);
      var now = new Date();
      status.className = 'status-line';
      status.textContent = '已更新 ' + pad(now.getHours()) + ':' + pad(now.getMinutes()) + ':' + pad(now.getSeconds()) + ' · 每 60 秒自动刷新';
      if (scroll) scrollLaundryResult();
    })
    .catch(function (e) {
      status.className = 'status-line err';
      status.textContent = '查不到设备状态：' + friendlyHaierError(e) + '。点「查一下」重试。';
      if (scroll) scrollLaundryResult();
    })
    .then(function () {
      laundryBusy = false;
      setLaundryBusy(false);
    });
}
function startLaundryTimer() {
  stopLaundryTimer();
  laundryTimer = setInterval(function () { refreshLaundryDevices(false); }, HAIER_REFRESH_MS);
}
function stopLaundryTimer() {
  if (laundryTimer) { clearInterval(laundryTimer); laundryTimer = null; }
}
function restoreLaundryPoint() {
  try {
    var saved = localStorage.getItem(LS_LAUNDRY_POINT);
    if (saved) { var v = parseInt(saved, 10); if (v) laundryPointId = v; }
  } catch (e) { /* 忽略 */ }
}
function enterLaundry() {
  restoreLaundryPoint();
  var status = $('#laundry-status');
  var fallback = $('#laundry-fallback');
  if (fallback) fallback.hidden = true;
  // 有已选点位才自动查 + 开 60 秒刷新；没选过只显示选择器 + 提示
  var afterPoints = function (res) {
    renderLaundryPoints();
    if (!laundryPointId) {
      status.className = 'status-line';
      status.textContent = '先选你的楼栋楼层，再点「查一下」。';
      return;
    }
    if (res && res.stale) status.textContent = '点位列表是缓存的（刚才没连上海乐），设备状态仍会实时查。';
    refreshLaundryDevices(true);
    startLaundryTimer();
  };
  if (laundryPoints.length) { afterPoints(null); return; }
  status.className = 'status-line';
  status.textContent = '正在拉点位列表…';
  loadLaundryPoints().then(function (res) {
    if (res.ok) { afterPoints(res); return; }
    status.className = 'status-line err';
    status.textContent = '点位列表拉不到：' + friendlyHaierError(res.error) + '。';
    if (fallback) fallback.hidden = false;
    renderLaundryPoints();
    // 点位列表失败也不耽误查已选点位的设备；没选过点位时不自动查
    if (laundryPointId) {
      refreshLaundryDevices(true).then(function () {
        if (status.textContent.indexOf('已更新') === 0) {
          status.className = 'status-line err';
          status.textContent = '点位列表拉不到：' + friendlyHaierError(res.error) + '（设备状态仍可实时查）。';
        }
      });
      startLaundryTimer();
    }
  });
}

/* ---------- 切换 / 渲染 ---------- */
function renderAll() {
  renderToday(); renderSchedule(); renderHomework(); renderGrades(); renderParcels(); renderPower(); renderWash();
}
/* 板块结构（方案 B）：底部导航 4 个——今日 / 学习 / 生活 / 我的；
   子视图归属：课表·作业·成绩属学习；洗衣·快递·电费属生活；
   导入·关于·数据备份属我的。导航高亮跟所属 hub 走。 */
var HUB_OF = {
  today: 'today', study: 'study', life: 'life', mine: 'mine',
  schedule: 'study', homework: 'study', grades: 'study',
  laundry: 'life', parcels: 'life', electricity: 'life',
  import: 'mine', about: 'mine', data: 'mine',
  author: 'mine', feedback: 'mine', tip: 'mine'
};
function switchView(name) {
  $$('.view').forEach(function (v) { v.classList.toggle('active', v.id === 'view-' + name); });
  var hub = HUB_OF[name] || name;
  $$('#tabbar button').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-view') === hub); });
  if (name === 'today') renderToday();
  if (name === 'schedule') renderSchedule();
  if (name === 'homework') renderHomework();
  if (name === 'grades') renderGrades();
  if (name === 'import') renderImport();
  if (name === 'parcels') renderParcels();
  if (name === 'electricity') { renderPower(); renderWash(); }
  if (name === 'laundry') enterLaundry();
  else stopLaundryTimer(); // 离开洗衣页停掉 60 秒自动刷新
  window.scrollTo(0, 0);
}

function fillCourseSelects() {
  var names = TT ? courseNames() : [];
  ['#hw-course', '#grade-course'].forEach(function (sel) {
    $(sel).innerHTML = names.map(function (n) { return '<option>' + esc(n) + '</option>'; }).join('') +
      '<option>其他</option>';
  });
}

/* ---------- 建议反馈：拼 mailto 发到作者邮箱 ---------- */
function buildFeedbackMailto() {
  var content = ($('#feedback-content').value || '').trim();
  if (!content) return null;
  var name = ($('#feedback-name').value || '').trim();
  var body = content + (name ? '\n\n— ' + name : '');
  return 'mailto:meiyzzn1@gmail.com?subject=' + encodeURIComponent('漯食通建议反馈') +
    '&body=' + encodeURIComponent(body);
}

function bindEvents() {
  $$('#tabbar button').forEach(function (b) {
    b.addEventListener('click', function () { switchView(b.getAttribute('data-view')); });
  });
  $$('[data-goto]').forEach(function (el) {
    el.addEventListener('click', function () { switchView(el.getAttribute('data-goto')); });
  });
  $$('[data-back]').forEach(function (b) {
    b.addEventListener('click', function () { switchView(b.getAttribute('data-back')); });
  });
  $('#week-prev').addEventListener('click', function () { if (viewWeek > 1) { viewWeek--; renderSchedule(); } });
  $('#week-next').addEventListener('click', function () { if (viewWeek < 20) { viewWeek++; renderSchedule(); } });
  $('#week-current').addEventListener('click', function () { viewWeek = currentWeek; renderSchedule(); });

  $('#hw-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var title = $('#hw-title').value.trim();
    var deadline = $('#hw-deadline').value;
    if (!title || !deadline) return;
    DB.homework.push({ id: uid(), course: $('#hw-course').value, title: title, deadline: new Date(deadline).toISOString(), done: false });
    saveDB(); $('#hw-title').value = ''; $('#hw-deadline').value = '';
    renderHomework(); renderToday();
  });
  $('#grade-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var score = parseFloat($('#grade-score').value);
    var credit = parseFloat($('#grade-credit').value);
    if (isNaN(score) || score < 0 || score > 100 || isNaN(credit) || credit <= 0) { alert('分数填 0–100，学分要大于 0'); return; }
    DB.grades.push({ id: uid(), course: $('#grade-course').value, score: score, credit: credit });
    saveDB(); $('#grade-score').value = ''; $('#grade-credit').value = '';
    renderGrades();
  });
  $('#wash-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var date = $('#wash-date').value;
    if (!date) { alert('请选择日期'); return; }
    DB.washLog.push({ id: uid(), type: $('#wash-type').value, date: date, note: $('#wash-note').value.trim() });
    saveDB(); $('#wash-date').value = ''; $('#wash-note').value = '';
    renderWash();
  });
  $('#btn-export').addEventListener('click', function () {
    var blob = new Blob([JSON.stringify(DB, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'luoshitong-data.json';
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  });
  $('#btn-import').addEventListener('click', function () { $('#import-file').click(); });
  $('#import-file').addEventListener('change', function (e) {
    var f = e.target.files[0];
    if (!f) return;
    var r = new FileReader();
    r.onload = function () {
      try {
        var data = JSON.parse(r.result);
        if (!data || typeof data !== 'object' || !Array.isArray(data.homework) || !Array.isArray(data.grades)) throw new Error('bad');
        DB = data;
        if (!DB.power) DB.power = defaultDB().power;
        if (!DB.washLog) DB.washLog = [];
        if (!DB.parcels) DB.parcels = [];
        saveDB(); renderAll();
        alert('导入成功');
      } catch (err) { alert('导入失败：文件不是漯食通的备份'); }
    };
    r.readAsText(f);
    e.target.value = '';
  });
  $('#btn-clear').addEventListener('click', function () {
    if (!confirm('确定清空全部数据吗？作业、成绩、快递、电费记录都会删掉，建议先导出备份。')) return;
    DB = defaultDB();
    saveDB(); renderAll();
  });

  /* 顶栏班级切换 */
  var classSel = $('#class-select');
  if (classSel) classSel.addEventListener('change', function () {
    var v = classSel.value;
    if (!v) return; // 「请选择班级」占位，不选班
    loadClass(v).catch(function () { renderAll(); });
  });

  /* 洗衣页 */
  $('#laundry-refresh').addEventListener('click', function () { refreshLaundryDevices(true); });
  $('#laundry-point').addEventListener('change', function () {
    var v = parseInt($('#laundry-point').value, 10);
    if (!v) return;
    laundryPointId = v;
    try { localStorage.setItem(LS_LAUNDRY_POINT, String(v)); } catch (e) { /* 忽略 */ }
    refreshLaundryDevices(true);
    startLaundryTimer(); // 新访客刚选点位时进页没开定时器，这里补开
  });
  $('#laundry-points-refresh').addEventListener('click', function () {
    var btn = $('#laundry-points-refresh');
    var status = $('#laundry-status');
    btn.disabled = true;
    btn.textContent = '刷新中…';
    status.className = 'status-line';
    status.textContent = '正在刷新点位列表…';
    loadLaundryPoints().then(function (res) {
      btn.disabled = false;
      btn.textContent = '刷新点位列表';
      if (res.ok) {
        renderLaundryPoints();
        status.textContent = res.stale ? '点位列表是缓存的（刚才没连上海乐）。' : '点位列表已刷新，共 ' + laundryPoints.length + ' 个点位。';
        if (laundryPointId) refreshLaundryDevices(true);
      } else {
        status.className = 'status-line err';
        status.textContent = '点位列表拉不到：' + friendlyHaierError(res.error) + '。';
        $('#laundry-fallback').hidden = false;
      }
    });
  });
  $('#laundry-point-go').addEventListener('click', function () {
    var v = parseInt($('#laundry-point-id').value, 10);
    if (!v) { alert('请先填点位 id（数字，如 40704）'); return; }
    laundryPointId = v;
    try { localStorage.setItem(LS_LAUNDRY_POINT, String(v)); } catch (e) { /* 忽略 */ }
    var fallback = $('#laundry-fallback');
    if (fallback) fallback.hidden = true;
    renderLaundryPoints();
    refreshLaundryDevices(true);
    startLaundryTimer(); // 手动填 id 查点位时同样补开定时器
  });

  $('#feedback-send').addEventListener('click', function () {
    var url = buildFeedbackMailto();
    if (!url) { alert('请先写建议内容'); return; }
    window.location.href = url; // 打开邮件 App，把建议发到作者邮箱
  });

  /* 导入页 */
  $$('#import-subtabs .subtab').forEach(function (b) {
    b.addEventListener('click', function () { switchImportTab(b.getAttribute('data-import-tab')); });
  });
  $('#manual-form').addEventListener('submit', function (e) { e.preventDefault(); addManualCourse(); });
  $('#import-image-file').addEventListener('change', function (e) {
    var f = e.target.files[0];
    if (f) handleImageFile(f);
    e.target.value = '';
  });
  $('#import-ocr-debug-export').addEventListener('click', exportOcrDebugData);
  $('#import-excel-file').addEventListener('change', function (e) {
    var f = e.target.files[0];
    if (f) handleExcelFile(f);
    e.target.value = '';
  });
  $('#review-list').addEventListener('change', function (e) {
    var input = e.target;
    var item = input.closest ? input.closest('[data-key]') : null;
    if (!item) return;
    var row = findImportRow(item.getAttribute('data-key'));
    if (!row) return;
    var f = input.getAttribute('data-f');
    if (f === 'weekday' || f === 'slot') row[f] = +input.value;
    else if (f === 'weeksText') {
      row.weeksText = input.value;
      var parsed = parseWeeksText(input.value);
      row.weeks = parsed.weeks;
      row.weeksLabel = parsed.label || input.value;
      renderReviewList();
    } else if (f) row[f] = input.value;
  });
  $('#review-list').addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('[data-review-del]') : null;
    if (!btn) return;
    var key = btn.getAttribute('data-review-del');
    importRows = importRows.filter(function (r) { return r.key !== key; });
    renderReviewList();
  });
  $('#review-add-empty').addEventListener('click', function () {
    importRows.push(makeImportRow({ name: '', teacher: '', room: '', weekday: 1, slot: 1, weeksText: '' }));
    renderReviewList();
  });
  $('#review-clear').addEventListener('click', function () {
    if (!importRows.length) return;
    if (!confirm('确定清空核对列表吗？')) return;
    importRows = [];
    renderReviewList();
  });
  $('#import-save').addEventListener('click', saveImportedClass);
  $('#import-export').addEventListener('click', exportImportedJSON);
  $('#local-class-list').addEventListener('click', function (e) {
    var viewBtn = e.target.closest ? e.target.closest('[data-local-view]') : null;
    if (viewBtn) { loadClass(viewBtn.getAttribute('data-local-view')); return; }
    var delBtn = e.target.closest ? e.target.closest('[data-local-del]') : null;
    if (delBtn) deleteLocalClass(delBtn.getAttribute('data-local-del'));
  });
}

/* ---------- 导入课表 ---------- */
var importRows = [];        // 核对列表：{key, name, teacher, room, weekday, slot, weeksText, weeks, weeksLabel}
var importImageDataUrl = null;
var lastOcrDebugData = null;
var CDN_XLSX = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
var CDN_TESS = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';

var scriptCache = {};
function loadScript(src) {
  if (scriptCache[src]) return scriptCache[src];
  scriptCache[src] = new Promise(function (resolve, reject) {
    var s = document.createElement('script');
    s.src = src;
    s.onload = function () { resolve(); };
    s.onerror = function () { reject(new Error('加载失败：' + src)); };
    document.head.appendChild(s);
  });
  return scriptCache[src];
}

/* 周次文本解析：'5-19' '5-19周' '5-19单周' '5-19周（单周）' '18-19周（单周）' '19' '每周' '5,7,9' */
function weeksRange(a, b) {
  var out = [];
  for (var w = a; w <= b; w++) out.push(w);
  return out;
}
function parseWeeksText(text) {
  var raw = String(text == null ? '' : text).replace(/\s+/g, '');
  if (!raw) return { weeks: [], label: '' };
  if (/每周/.test(raw)) return { weeks: weeksRange(5, 19), label: '每周' }; // 本校 1–4 周军训无课，有效学期为 5–19 周
  var oddOnly = /单周/.test(raw);
  var evenOnly = /双周/.test(raw);
  var m = raw.match(/(\d+)\s*[-~～]\s*(\d+)/);
  if (m) {
    var a = Math.min(+m[1], +m[2]), b = Math.max(+m[1], +m[2]);
    var weeks = weeksRange(a, b);
    if (oddOnly) weeks = weeks.filter(function (w) { return w % 2 === 1; });
    if (evenOnly) weeks = weeks.filter(function (w) { return w % 2 === 0; });
    return { weeks: weeks, label: a + '-' + b + '周' + (oddOnly ? '（单周）' : evenOnly ? '（双周）' : '') };
  }
  var parts = raw.split(/[，,、]/);
  if (parts.length > 1) {
    var list = [];
    parts.forEach(function (part) {
      var n = part.match(/(\d+)/);
      if (n) list.push(+n[1]);
    });
    list = list.filter(function (w, i) { return list.indexOf(w) === i; }).sort(function (a, b) { return a - b; });
    return { weeks: list, label: raw };
  }
  var single = raw.match(/(\d+)/);
  if (single) return { weeks: [+single[1]], label: single[1] + '周' };
  return { weeks: [], label: raw };
}

function roomShortOf(room) {
  var r = String(room || '').trim();
  if (!r) return '';
  var m = r.match(/^[A-Z]\d+-\d+/);
  if (m) return m[0];
  m = r.match(/^[A-Z]\d+/);
  if (m) return m[0];
  return r.slice(0, 6);
}
function makeImportRow(partial) {
  var parsed = parseWeeksText(partial.weeksText || partial.weeksLabel || '');
  return {
    key: uid(),
    name: String(partial.name || '').trim(),
    teacher: String(partial.teacher || '').trim(),
    room: String(partial.room || '').trim(),
    weekday: +partial.weekday || 1,
    slot: +partial.slot || 1,
    weeksText: String(partial.weeksText || partial.weeksLabel || '').trim(),
    weeks: parsed.weeks,
    weeksLabel: parsed.label || String(partial.weeksText || '').trim()
  };
}

/* ---------- 核对列表 ---------- */
var WD_NAMES = ['一', '二', '三', '四', '五', '六', '日'];
function slotOptions(selected) {
  return DEFAULT_PERIODS.map(function (p) {
    return '<option value="' + p.slot + '"' + (p.slot === selected ? ' selected' : '') + '>' +
      p.label + ' ' + p.start + '–' + p.end + '</option>';
  }).join('');
}
function weekdayOptions(selected) {
  return WD_NAMES.map(function (n, i) {
    return '<option value="' + (i + 1) + '"' + ((i + 1) === selected ? ' selected' : '') + '>星期' + n + '</option>';
  }).join('');
}
function renderReviewList() {
  var list = $('#review-list');
  $('#review-count').textContent = importRows.length + ' 门';
  if (!importRows.length) {
    list.innerHTML = '<div class="empty">列表是空的。用上面三种方式加课，进来后在这里核对。</div>';
    return;
  }
  list.innerHTML = importRows.map(function (row) {
    var warn = (!row.weeks || !row.weeks.length)
      ? '<div class="hint review-warn">⚠️ 周次解析失败，请改成如 5-19、5-19单周、19 的格式</div>' : '';
    return '<div class="item" data-key="' + row.key + '">' +
      '<div class="review-grid">' +
      '<label class="full">课程名<input type="text" data-f="name" value="' + esc(row.name) + '"></label>' +
      '<label>教师<input type="text" data-f="teacher" value="' + esc(row.teacher) + '"></label>' +
      '<label>教室<input type="text" data-f="room" value="' + esc(row.room) + '"></label>' +
      '<label>星期<select data-f="weekday">' + weekdayOptions(row.weekday) + '</select></label>' +
      '<label>时段<select data-f="slot">' + slotOptions(row.slot) + '</select></label>' +
      '<label>周次<input type="text" data-f="weeksText" value="' + esc(row.weeksText) + '" placeholder="如 5-19、5-19单周、19"></label>' +
      '</div>' + warn +
      '<div class="item-actions"><button class="btn btn-danger" type="button" data-review-del="' + row.key + '">删除这门</button></div></div>';
  }).join('');
}
function findImportRow(key) {
  var found = null;
  importRows.forEach(function (r) { if (r.key === key) found = r; });
  return found;
}
function renderUnparsed(list) {
  var box = $('#import-unparsed');
  if (!box) return;
  if (!list || !list.length) { box.innerHTML = ''; return; }
  box.innerHTML = '<h3 style="margin-top:12px">没认出来的行（' + list.length + '）</h3>' +
    list.map(function (u) {
      return '<p class="muted">第 ' + u.row + ' 行：' + esc(u.text) + '</p>';
    }).join('') +
    '<p class="hint">上面这些请对照原图，用「手动输入」或在核对列表里「加一行空白」补上。</p>';
}

/* ---------- 手动输入 ---------- */
function addManualCourse() {
  var name = $('#m-name').value.trim();
  var weeksText = $('#m-weeks').value.trim();
  if (!name) { alert('请先填课程名'); return; }
  var parsed = parseWeeksText(weeksText);
  if (!weeksText || !parsed.weeks.length) { alert('周次填得不对，格式如 5-19、5-19单周、19、每周'); return; }
  importRows.push(makeImportRow({
    name: name,
    teacher: $('#m-teacher').value,
    room: $('#m-room').value,
    weekday: $('#m-weekday').value,
    slot: $('#m-slot').value,
    weeksText: weeksText
  }));
  $('#m-weekday').value = '1';
  $('#m-slot').value = '1';
  $('#m-weeks').value = '';
  renderReviewList();
  var card = $('#review-list');
  if (card && card.scrollIntoView) card.scrollIntoView();
}

/* ---------- Excel 导入 ---------- */
function parseOverviewRow(cells) {
  // cells: [课程名, 教师, 星期+时段, 周次, 教室]
  var name = String(cells[0] == null ? '' : cells[0]).trim();
  if (!name || /课程|课表|星期/.test(name)) return null;
  var timeText = String(cells[2] == null ? '' : cells[2]).replace(/\s+/g, '');
  var wm = timeText.match(/星期([一二三四五六日天])/);
  if (!wm) return null;
  var weekday = '一二三四五六'.indexOf(wm[1]) + 1;
  if (wm[1] === '日' || wm[1] === '天') weekday = 7;
  var slot = 0;
  if (/上午[一1]/.test(timeText)) slot = 1;
  else if (/上午[二2]/.test(timeText)) slot = 2;
  else if (/下午[三3]/.test(timeText)) slot = 3;
  else if (/下午[四4]/.test(timeText)) slot = 4;
  else if (/晚上[五5]/.test(timeText)) slot = 5;
  if (!slot) return null;
  var weeksText = String(cells[3] == null ? '' : cells[3]).trim();
  var parsed = parseWeeksText(weeksText);
  if (!parsed.weeks.length) return null;
  var teacher = String(cells[1] == null ? '' : cells[1]).trim();
  if (teacher === '—' || teacher === '-') teacher = '';
  var room = String(cells[4] == null ? '' : cells[4]).trim();
  if (room === '—' || room === '-') room = '';
  return makeImportRow({
    name: name,
    teacher: teacher,
    room: room,
    weekday: weekday,
    slot: slot,
    weeksText: weeksText
  });
}
function parseOverviewRows(rows) {
  var courses = [], unparsed = [];
  rows.forEach(function (cells, i) {
    if (!cells || !cells.length) return;
    var first = String(cells[0] == null ? '' : cells[0]).trim();
    if (!first) return;
    var row = parseOverviewRow(cells);
    if (row) courses.push(row);
    else if (!/课程|课表|院（系）|年级|专业|班级/.test(first)) {
      unparsed.push({ row: i + 1, text: cells.map(function (c) { return String(c == null ? '' : c).trim(); }).filter(Boolean).join(' | ') });
    }
  });
  return { courses: courses, unparsed: unparsed };
}
function handleExcelFile(file) {
  var status = $('#import-excel-status');
  status.className = 'status-line';
  status.textContent = '正在加载解析库…';
  loadScript(CDN_XLSX).then(function () {
    status.textContent = '正在读取 Excel…';
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(r.result); };
      r.onerror = function () { reject(new Error('读文件失败')); };
      r.readAsArrayBuffer(file);
    });
  }).then(function (buf) {
    var wb = XLSX.read(buf, { type: 'array' });
    var ws = wb.Sheets['课程总览'] || wb.Sheets[wb.SheetNames[0]];
    if (!ws) throw new Error('找不到工作表');
    var rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
    var res = parseOverviewRows(rows);
    res.courses.forEach(function (c) { importRows.push(c); });
    renderReviewList();
    renderUnparsed(res.unparsed);
    status.textContent = '识别出 ' + res.courses.length + ' 门课' +
      (res.unparsed.length ? '，' + res.unparsed.length + ' 行没认出来（见下方），请手动补' : '，请在下面逐项核对');
  }).catch(function (e) {
    status.className = 'status-line err';
    status.textContent = 'Excel 解析失败：' + (e && e.message ? e.message : '未知错误') + '。请检查是不是学校发的课表 Excel，或改用手动输入。';
  });
}

/* ---------- 图片导入 ---------- */
function handleImageFile(file) {
  var status = $('#import-image-status');
  var preview = $('#import-image-preview');
  var rawBox = $('#import-ocr-raw');
  var rawText = $('#import-ocr-text');
  var debugBtn = $('#import-ocr-debug-export');
  status.className = 'status-line';
  status.textContent = '正在加载识别库…';
  rawBox.hidden = true;
  rawText.textContent = '';
  debugBtn.hidden = true;
  lastOcrDebugData = null;
  var reader = new FileReader();
  reader.onload = function () {
    importImageDataUrl = reader.result;
    preview.innerHTML = '<img class="img-preview" src="' + importImageDataUrl + '" alt="课表图片">';
    loadScript(CDN_TESS).then(function () {
      status.textContent = '正在识别图片（第一次要下载中文语言包，请连 Wi-Fi）…';
      return Tesseract.recognize(importImageDataUrl, 'chi_sim+eng', {
        logger: function (m) {
          if (m.status === 'recognizing text') status.textContent = '正在识别… ' + Math.round((m.progress || 0) * 100) + '%';
          else if (m.status) status.textContent = '正在加载识别库… ' + m.status;
        }
      });
    }).then(function (res) {
      var data = res.data || {};
      rawText.textContent = data.text || '';
      rawBox.hidden = false;
      lastOcrDebugData = buildOcrDebugData(data, file);
      debugBtn.hidden = false;
      var parsed = parseOcrResult(data);
      lastOcrDebugData = buildOcrDebugData(data, file, parsed);
      var diag = '（表头认出 ' + (parsed.colCount || 0) + '/7 · 行认出 ' + (parsed.rowCount || 0) + '/5）';
      parsed.courses.forEach(function (c) { importRows.push(c); });
      renderReviewList();
      renderUnparsed(parsed.unparsed);
      if (!parsed.courses.length) {
        status.className = 'status-line err';
        status.textContent = '没从图片里认出课程。图片可能太糊、太暗或不是课程总览表。请对着上面这张图，用「手动输入」一门一门填。' + diag;
      } else {
        status.textContent = '识别出 ' + parsed.courses.length + ' 门课（识别一定会错，请在下面逐项核对）' +
          (parsed.unparsed.length ? '，' + parsed.unparsed.length + ' 处没认出来' : '') + ' ' + diag;
      }
    }).catch(function (e) {
      status.className = 'status-line err';
      status.textContent = '识别失败：' + (e && e.message ? e.message : '未知错误') + '。可能是网络问题（语言包没下载下来）或图片太大。请重试，或对着图片用「手动输入」。';
    });
  };
  reader.onerror = function () {
    status.className = 'status-line err';
    status.textContent = '读图片失败，请换一张图再试。';
  };
  reader.readAsDataURL(file);
}

/* 调试导出：words / lines 直接保留 Tesseract 返回的原始对象，
   不裁剪 bbox、confidence 或其他字段。真实图片数据用于修解析逻辑。 */
function buildOcrDebugData(data, image, parsed) {
  data = data || {};
  parsed = parsed || {};
  image = image || {};
  return {
    format: 'luoshitong-ocr-debug',
    schemaVersion: 1,
    appVersion: '2.4.7',
    exportedAt: new Date().toISOString(),
    language: 'chi_sim+eng',
    image: {
      name: image.name || '',
      type: image.type || '',
      size: image.size || 0,
      lastModified: image.lastModified || 0
    },
    parseDiagnostics: {
      colCount: parsed.colCount || 0,
      rowCount: parsed.rowCount || 0,
      courseCount: parsed.courses ? parsed.courses.length : 0,
      unparsedCount: parsed.unparsed ? parsed.unparsed.length : 0
    },
    words: Array.isArray(data.words) ? data.words : [],
    lines: Array.isArray(data.lines) ? data.lines : []
  };
}
function exportOcrDebugData() {
  if (!lastOcrDebugData) {
    alert('还没有可导出的识别数据，请先选一张课表图片并等待识别完成。');
    return;
  }
  var blob = new Blob([JSON.stringify(lastOcrDebugData, null, 2)], { type: 'application/json' });
  var a = document.createElement('a');
  var stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  a.href = URL.createObjectURL(blob);
  a.download = 'luoshitong-ocr-debug-' + stamp + '.json';
  a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
}

/* OCR 结果解析：尽力而为，一定会错，靠核对列表兜底。
   思路：用词级坐标框定位「星期一..日」表头定列、左侧「一..五」定行，
   再把词按格子归组；每格按「课程名 / 教师 [周次][时段] / 教室」的格式拆。
   容错（v2.4.2）：表头认劈认错时放宽匹配，认出 ≥3 个就插值补齐 7 列；行号认出 ≥2 个
   就插值补齐 5 行；少于这个数仍按原逻辑返回空。
   容错（v2.4.3）：行检测不再依赖左侧 tiny 的「一..五」行号——真实 OCR 里这些单字基本认不
   出来（手机实测行号全灭），主路改用含周次模式的词做锚点聚类出行高，认不出锚点时才回退
   到标签检测；行聚类失败仍返回空。
   容错（v2.4.4）：词级锚点也靠不住——真实 OCR 常把 “[6-17周]” 拆成 “[6-17”+“周]”
   两个词，单个词匹配不到周次模式，锚点不足 → 行返回空 → 仍 0 门。主路改用 data.lines
   的行文本做锚点（行内文字是完整的，周次不被拆散），词级锚点做后备，再回退标签检测。
   返回值多带 colCount（表头认出数 0–7）与 rowCount（行认出数 0–5），回调拼进状态行
   方便下次截图直接看出卡在哪一步。
   容错（v2.4.5）：列校准改用正文锚点——表头间距 ≠ 正文间距，照片透视让正文列相对
   表头漂移，插值列用表头间距外推会把边界附近的词分到左邻列（手机实测周二的课跑
   到周一、周四 5-6 节的课跑到周三）。对直接认出的列取周次锚点 cx 中位值（正文位
   置）与正文间距，插值列以最近已认出列的正文位置为锚外推；教师提取加兜底（周次
   括号前紧邻的 2–4 字中文名，名字前须是非中文字符、且不是课程名本身或其子串）；
   没认出来的行标真实行号（slot）不再是 0。
   容错（v2.4.6）：列校准不再依赖周次锚点——真实 OCR 里周次模式几乎全碎，v2.4.5
   的校准无锚可用、静默回退表头位置，真机输出与 v2.4.4 一模一样。改用全部正文词
   的 cx 聚类成列簇（与行聚类同一套切分/合并办法），再用直接认出的列拟合漂移直
   线把簇映射到星期（单纯“最近表头列”在透视下会错，周二簇离表头周一更近）；周
   次/节次匹配放宽一个杂字（“[5-19 本 周”也能认）；有课程名模样且有节次或教室
   但周次实在取不到的格子晋升为核对行、周次留空待填，不再丢进没认出来的行。 */
function parseOcrResult(data) {
  var words = (data.words || []).filter(function (w) { return w.text && String(w.text).trim(); });
  var courses = [], unparsed = [];
  if (!words.length) return { courses: courses, unparsed: unparsed, colCount: 0, rowCount: 0 };
  var cols = detectOcrColumns(words);
  cols = calibrateOcrColumns(words, data.lines, cols); // v2.4.6：正文词 cx 聚类＋漂移拟合校准列位置
  var rows = detectOcrRows(words, cols, data.lines);
  if (cols.length === 7 && rows.length >= 2) {
    var cells = groupOcrWords(words, cols, rows);
    Object.keys(cells).forEach(function (key) {
      var parts = key.split('-');
      var parsed = parseOcrCell(cells[key], +parts[0], +parts[1]);
      if (parsed) {
        var dup = false;
        courses.forEach(function (c) { if (c.name === parsed.name && c.weekday === parsed.weekday && c.slot === parsed.slot) dup = true; });
        if (!dup) courses.push(parsed);
      } else if (cells[key].replace(/\s+/g, '').length > 1) {
        unparsed.push({ row: +parts[1], text: cells[key].replace(/\n/g, ' / ') });
      }
    });
  }
  return { courses: courses, unparsed: unparsed, colCount: cols.length, rowCount: rows.length };
}
/* 表头检测：先精确匹配「星期X」，再放宽接受含「星期」＋一二三四五六日任一字的词
   （如「星期四|」「|星期六」，Tesseract 常把表头认劈、认错）；认出 ≥3 个就用相邻表头的中位
   横向间距外推补齐缺失列，凑满 7 列；认出少于 3 个仍返回空（原逻辑）。 */
function detectOcrColumns(words) {
  var order = ['一', '二', '三', '四', '五', '六', '日'];
  var map = {};
  words.forEach(function (w) {
    var m = String(w.text).match(/^星期([一二三四五六日])$/);
    if (m && !map[m[1]]) map[m[1]] = w;
  });
  words.forEach(function (w) {
    var t = String(w.text);
    if (!/星期/.test(t)) return;
    var m = t.match(/星期[^一二三四五六日]*([一二三四五六日])/);
    if (m && !map[m[1]]) map[m[1]] = w;
  });
  // 第三遍：拆分形式——“星期”与紧邻其后的单字 weekday（如“星期”+“四”）配对。
  // Tesseract 常把“星期四”拆成两个词；只认同基线、右侧相邻的单字，不会误伤课程文字。
  words.forEach(function (w) {
    if (String(w.text) !== '星期') return;
    var b = w.bbox || { x0: 0, x1: 0, y0: 0, y1: 0 };
    var wcy = (b.y0 + b.y1) / 2, wh = Math.max(b.y1 - b.y0, 1);
    var best = null, bestD = 1e9;
    words.forEach(function (w2) {
      var t2 = String(w2.text).trim();
      if (!/^[一二三四五六日]$/.test(t2)) return;
      var b2 = w2.bbox || { x0: 0, x1: 0, y0: 0, y1: 0 };
      if (Math.abs((b2.y0 + b2.y1) / 2 - wcy) > Math.max(10, wh * 0.6)) return;
      var gap = b2.x0 - b.x1;
      if (gap < -4 || gap > wh * 1.5) return;
      if (Math.abs(gap) < bestD) { bestD = Math.abs(gap); best = { ch: t2, b2: b2 }; }
    });
    if (best && !map[best.ch]) {
      map[best.ch] = { text: '星期' + best.ch, bbox: { x0: b.x0, x1: best.b2.x1, y0: Math.min(b.y0, best.b2.y0), y1: Math.max(b.y1, best.b2.y1) } };
    }
  });
  var found = [];
  order.forEach(function (n, i) {
    if (map[n]) {
      var b = map[n].bbox || { x0: 0, x1: 0, y0: 0, y1: 0 };
      found.push({ weekday: i + 1, x0: b.x0, x1: b.x1, cx: (b.x0 + b.x1) / 2, cy: (b.y0 + b.y1) / 2, w: Math.max(b.x1 - b.x0, 1), direct: true });
    }
  });
  if (found.length < 3) return [];
  if (found.length === 7) return found;
  var gaps = [];
  for (var i = 1; i < found.length; i++) {
    var d = found[i].weekday - found[i - 1].weekday;
    if (d > 0) gaps.push((found[i].cx - found[i - 1].cx) / d);
  }
  gaps.sort(function (a, b) { return a - b; });
  var step = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 0;
  if (!(step > 0)) return [];
  var cys = found.map(function (c) { return c.cy; }).sort(function (a, b) { return a - b; });
  var cyMid = cys[Math.floor(cys.length / 2)];
  var ws = found.map(function (c) { return c.w; }).sort(function (a, b) { return a - b; });
  var wMid = ws[Math.floor(ws.length / 2)];
  var cols = found.slice();
  order.forEach(function (n, i) {
    var wd = i + 1, has = false;
    cols.forEach(function (c) { if (c.weekday === wd) has = true; });
    if (has) return;
    var anchor = null, bestD = 1e9;
    found.forEach(function (c) { var dd = Math.abs(c.weekday - wd); if (dd < bestD) { bestD = dd; anchor = c; } });
    if (!anchor) return;
    var cx = anchor.cx + step * (wd - anchor.weekday);
    cols.push({ weekday: wd, x0: cx - wMid / 2, x1: cx + wMid / 2, cx: cx, cy: cyMid, direct: false });
  });
  cols.sort(function (a, b) { return a.weekday - b.weekday; });
  return cols.length === 7 ? cols : [];
}
/* 列校准（v2.4.6）：v2.4.5 的正文锚点校准在真实 OCR 上静默失效——周次模式常碎成
   “[6-17”+“周]” 两个词，词级锚点为 0；行级锚点又因行宽被过滤，校准无锚可用、回退
   表头位置，真机输出与 v2.4.4 一模一样（周二的课仍在周一）。不要再拿“周次锚点”
   做列校准的唯一信号源。
   新做法：取全部正文词的 cx 聚类成列簇（与行聚类同一套切分/合并办法），簇中心即
   正文列位置；再用“漂移拟合”把簇映射到星期上——直接认出的列（四五六日）在右侧，
   漂移小于半列距，其最近簇可信，以这些锚点拟合“正文位置 = a + b×星期”直线（≥2
   个锚点最小二乘；1 个锚点用恒定平移；0 个锚点退回表头位置），簇按预测位置贪心
   一对一映射。单纯“最近表头列”映射在透视下是错的：正文周二簇离表头周一（47）
   比离表头周二（113）更近，必须用拟合后的预测位置映射。簇数少于 7 时（如星期日
   无课）没有簇的列保留表头位置；多于 7 时从最小间隔起合并回 7 簇。表头检测本身
   不动。聚类与拟合都写在本函数内（不新增顶层函数，旧单元测试只按名提取既有函数）。 */
function calibrateOcrColumns(words, lines, cols) {
  if (!cols || cols.length !== 7) return cols;
  var steps = [];
  for (var i = 1; i < cols.length; i++) steps.push(cols[i].cx - cols[i - 1].cx);
  steps.sort(function (a, b) { return a - b; });
  var headerStep = steps.length ? steps[Math.floor(steps.length / 2)] : 0;
  if (!(headerStep > 0)) return cols;
  var headerCy = Math.min.apply(null, cols.map(function (c) { return c.cy; }));
  var ws = words || [];
  /* 行高估计：正文词 cy 聚类，相邻簇中心间距的中位值；低估时不低于半个表头间距。
     只用于算表头带的上界（表头行 cy + 0.5×行高），把表头行和标题行排除在聚类外。 */
  var cys = [];
  ws.forEach(function (w) {
    var b = w.bbox || { x0: 0, x1: 0, y0: 0, y1: 0 };
    var cy = (b.y0 + b.y1) / 2;
    if (cy > headerCy + 10) cys.push(cy);
  });
  cys.sort(function (a, b) { return a - b; });
  var rowHeight = headerStep;
  if (cys.length >= 2) {
    var cyClusters = splitByMedianGap(cys);
    if (cyClusters && cyClusters.length >= 2) {
      var means = cyClusters.map(function (cl) {
        var s = 0; cl.forEach(function (v) { s += v; }); return s / cl.length;
      });
      var cgaps = [];
      for (var i = 1; i < means.length; i++) cgaps.push(means[i] - means[i - 1]);
      cgaps.sort(function (a, b) { return a - b; });
      var g = cgaps[Math.floor(cgaps.length / 2)];
      if (g > 0) rowHeight = Math.max(g, headerStep * 0.5);
    }
  }
  var topCut = headerCy + 0.5 * rowHeight;
  /* 最左侧标签列的词排除：行标单字按文字认（“一..五”“第X”“上/下/午/晚”），另加
     一道远左 cx guard——阈值取第一列表头 cx − 1.0×列间距而不是 0.5×：透视下正文
     周一列整体左移，0.5× 会把周一正文词整个排除掉（v2.4.5 测试几何里周一正文词
     cx 在 7..117 之间，而 200−0.5×160=120），1.0× 只排除远在表格以左的碎词。 */
  var leftCut = cols[0].cx - headerStep;
  var xs = [];
  ws.forEach(function (w) {
    var t = String(w.text || '').trim();
    if (!t) return;
    var b = w.bbox || { x0: 0, x1: 0, y0: 0, y1: 0 };
    var cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
    if (cy < topCut) return;
    if (/^[一二三四五]$/.test(t) || /^第[一二三四五]/.test(t) || /^[上下午晚]{1,2}$/.test(t)) return;
    if (cx < leftCut) return;
    xs.push(cx);
  });
  if (xs.length < 7) return cols;
  xs.sort(function (a, b) { return a - b; });
  /* cx 聚类（v2.4.6 改）：列密时列间空隙与列内空隙一样大，“最小间隔合并”会并错
     列（v2.4.2 测试几何：列间距 150、词跨度 ±70，列间空隙 35 与列内空隙 35 打平，
     并错后周二列被定到 287、“单周”碎片漏进周二格）。改用“等差打分”：正文列中
     心本应近似等差（表是规则网格），从最大的若干空隙里挑切分点（2–6 个），使切
     出各簇的中心间距方差最小；单个词的簇重罚（碎片不配做一列），中位间距与表头
     间距差太多时重罚。 */
  var n = xs.length, pref = [0], gi;
  for (gi = 0; gi < n; gi++) pref.push(pref[gi] + xs[gi]);
  var gaps = [];
  for (gi = 0; gi < n - 1; gi++) {
    var gz = xs[gi + 1] - xs[gi];
    if (gz > 0) gaps.push({ idx: gi, size: gz });
  }
  if (gaps.length < 2) return cols;
  gaps.sort(function (a, b) { return b.size - a.size; });
  var cand = gaps.slice(0, Math.min(16, gaps.length));
  cand.sort(function (a, b) { return a.idx - b.idx; });
  function groupMean(a, b) { return (pref[b + 1] - pref[a]) / (b - a + 1); }
  var best = null;
  function evaluate(cuts) {
    var bounds = [-1].concat(cuts, [n - 1]);
    var means = [], sizes = [], j;
    for (j = 0; j < bounds.length - 1; j++) {
      var s = bounds[j] + 1, e = bounds[j + 1];
      if (e < s) return null;
      sizes.push(e - s + 1);
      means.push(groupMean(s, e));
    }
    var diffs = [];
    for (j = 1; j < means.length; j++) diffs.push(means[j] - means[j - 1]);
    var sd = diffs.slice().sort(function (a, b) { return a - b; });
    var md = sd[Math.floor(sd.length / 2)];
    var sc = 0;
    diffs.forEach(function (d) { sc += (d - md) * (d - md); });
    sc = sc / diffs.length;
    sizes.forEach(function (sz) { if (sz < 2) sc += md * md; });
    if (!(md > headerStep * 0.5 && md < headerStep * 2)) sc += md * md * 10;
    /* 簇内跨度惩罚：只看中心间距方差会打败真解——真列中心受词布局（教师偏左、
       节次偏右）和各列行组成不同影响，并不严格等差，合并两列的粗簇反而方差更
       小（实测：密集表上真 6 簇方差 20.2，4 簇合并解方差 5.9；缺行输入上真解
       61.9，7 簇作弊解 60.7）。真列的词 cx 跨度小、合并列的跨度大，所以按各簇
       跨度的平方和（以列距归一化）加代价——用求和而不用均值，否则 2–3 个词的
       退化簇（跨度 0）会把均值拉低、稀释合并簇的惩罚；拆一列的解仍被上面的等
       差方差罚掉。1.5× 列距的硬阈值保留，防极端合并。 */
    var rangeTerm = 0;
    for (j = 0; j < bounds.length - 1; j++) {
      var lo = xs[bounds[j] + 1], hi = xs[bounds[j + 1]];
      var rr = (hi - lo) / headerStep;
      rangeTerm += rr * rr;
      if (hi - lo > headerStep * 1.5) sc += (hi - lo - headerStep * 1.5) * (hi - lo - headerStep * 1.5);
    }
    sc += rangeTerm * 100;
    return { score: sc, cuts: cuts.slice() };
  }
  function combine(start, k, chosen) {
    if (k === 0) {
      var r = evaluate(chosen);
      if (r && (!best || r.score < best.score)) best = r;
      return;
    }
    for (var i = start; i <= cand.length - k; i++) {
      chosen.push(cand[i].idx);
      combine(i + 1, k - 1, chosen);
      chosen.pop();
    }
  }
  for (var kk = 2; kk <= 6; kk++) {
    if (cand.length < kk) break;
    combine(0, kk, []);
  }
  if (!best) return cols;
  var bnds = [-1].concat(best.cuts, [n - 1]);
  var clusters = [];
  for (var jj = 0; jj < bnds.length - 1; jj++) {
    clusters.push(xs.slice(bnds[jj] + 1, bnds[jj + 1] + 1));
  }
  var centers = [];
  /* 单个词的簇基本是碎片（如某格 “[5-6” 的 “节]”），不配定义一列的位置：锚点
     和映射都只认 ≥2 个词的簇；碎片词本身仍由 groupOcrWords 按最近列中心归组。
     （没有这道过滤时，星期六单门课的 “节]” 碎片会抢走星期六锚点，把拟合斜率
     从 185 拉到 208，星期日无课的输入上星期六列会被定到 1034。） */
  clusters.forEach(function (cl) {
    if (cl.length < 2) return;
    var s = 0; cl.forEach(function (v) { s += v; }); centers.push(s / cl.length);
  });
  if (centers.length < 2) return cols;
  /* 漂移拟合：直接认出的列取最近簇（≤0.5×表头间距才可信）做锚点，一对一。 */
  var anchorPairs = []; // {wd, center, d}
  cols.forEach(function (c) {
    if (!c.direct) return;
    var best = null, bestD = 1e9;
    centers.forEach(function (cc) {
      var d = Math.abs(cc - c.cx);
      if (d < bestD) { bestD = d; best = cc; }
    });
    if (best != null && bestD <= headerStep * 0.5) anchorPairs.push({ wd: c.weekday, center: best, d: bestD });
  });
  anchorPairs.sort(function (a, b) { return a.d - b.d; });
  var anchors = [], usedC = {};
  anchorPairs.forEach(function (p) {
    if (usedC[p.center]) return;
    usedC[p.center] = true;
    anchors.push(p);
  });
  var predict = null;
  if (anchors.length >= 2) {
    var n = anchors.length, sx = 0, sy = 0, sxx = 0, sxy = 0;
    anchors.forEach(function (p) { sx += p.wd; sy += p.center; sxx += p.wd * p.wd; sxy += p.wd * p.center; });
    var den = n * sxx - sx * sx;
    if (den !== 0) {
      var b = (n * sxy - sx * sy) / den;
      var a = (sy - b * sx) / n;
      if (b > headerStep * 0.5 && b < headerStep * 2) {
        predict = (function (aa, bb) { return function (wd) { return aa + bb * wd; }; })(a, b);
      }
    }
  } else if (anchors.length === 1) {
    var p0 = anchors[0], shift = 0;
    cols.forEach(function (c) { if (c.weekday === p0.wd) shift = p0.center - c.cx; });
    predict = (function (sh) {
      return function (wd) {
        var h = null;
        cols.forEach(function (c) { if (c.weekday === wd) h = c.cx; });
        return h == null ? 0 : h + sh;
      };
    })(shift);
  }
  /* 簇按预测位置贪心一对一映射到星期；残差过大（>0.75×表头间距）的簇不映射，
     该列保留表头位置。无拟合时退回最近表头列。 */
  var assigned = {}; // weekday -> center
  var usedCenter = {};
  var candPairs = [];
  centers.forEach(function (cc) {
    cols.forEach(function (c) {
      var target = predict ? predict(c.weekday) : c.cx;
      candPairs.push({ cc: cc, wd: c.weekday, d: Math.abs(cc - target) });
    });
  });
  candPairs.sort(function (a, b) { return a.d - b.d; });
  candPairs.forEach(function (p) {
    if (assigned[p.wd] != null || usedCenter[p.cc]) return;
    if (predict && p.d > headerStep * 0.75) return;
    assigned[p.wd] = p.cc;
    usedCenter[p.cc] = true;
  });
  /* 单调性校验：已映射的列中心必须随星期严格递增，否则丢掉违规的后一个映射。 */
  var wds = Object.keys(assigned).map(Number).sort(function (a, b) { return a - b; });
  for (var i = 1; i < wds.length; i++) {
    if (assigned[wds[i]] <= assigned[wds[i - 1]]) delete assigned[wds[i]];
  }
  if (!Object.keys(assigned).length) return cols;
  return cols.map(function (c) {
    var nc = {}, k;
    for (k in c) nc[k] = c[k];
    var wHalf = (c.x1 - c.x0) / 2;
    if (assigned[c.weekday] != null) nc.cx = assigned[c.weekday];
    nc.x0 = nc.cx - wHalf;
    nc.x1 = nc.cx + wHalf;
    return nc;
  });
}
/* 行检测（v2.4.4）：分发器——先走行级锚点（data.lines 行文本完整，周次不被拆散），
   再走词级锚点（v2.4.3），最后回退标签检测（v2.4.2 插值）；三路都失败才返回空。
   行级锚点取含周次模式的行，以行 bbox 的 cy 聚类；词级锚点取含周次模式的词。
   聚类共用 clusterAnchorCys：相邻间隔超过中位间隔 2 倍处切分，少于 2 簇时用
   splitByBiggestJump 重试，多于 5 簇时从最小间隔起依次合并回 5 簇；每簇 cy 取均值
   即行高，slot 先按簇顺序取 1..5，再用簇内 [a-b节] 模式校准（parseOcrCell 的同款
   映射：1→1、3→2、5→3、7→4、9→5），校准后不严格递增时退回顺序。 */
function detectOcrRows(words, cols, lines) {
  if (!cols.length) return [];
  var clustered = detectOcrRowsByLineAnchors(lines, cols);
  if (clustered.length >= 2) return clustered;
  clustered = detectOcrRowsByAnchors(words, cols);
  if (clustered.length >= 2) return clustered;
  return detectOcrRowsByLabels(words, cols);
}
/* 锚点 cy 聚类成行（v2.4.4 抽出供行级/词级锚点共用）：已排序的 cy，相邻间隔超过中位
   间隔 2 倍处切分；切出少于 2 簇时用“最大间隔跳变”重试；多于 5 簇时从最小间隔起依次
   合并回 5 簇；每簇 cy 取均值即行高，slot 先按簇顺序取 1..5，再用校准函数按簇内
   [a-b节] 模式修正（calibrate(cy) 返回映射后的 slot，0 表示无校准信息）；校准后
   slot 不严格递增时退回顺序。 */
function clusterAnchorCys(cys, calibrate) {
  var clusters = splitByMedianGap(cys);
  if (!clusters || clusters.length < 2) clusters = splitByBiggestJump(cys);
  if (!clusters || clusters.length < 2) return [];
  while (clusters.length > 5) {
    var bestK = -1, bestGap = 1e9;
    for (var k = 0; k < clusters.length - 1; k++) {
      var gap = clusters[k + 1][0] - clusters[k][clusters[k].length - 1];
      if (gap < bestGap) { bestGap = gap; bestK = k; }
    }
    if (bestK < 0) return [];
    clusters[bestK] = clusters[bestK].concat(clusters[bestK + 1]);
    clusters.splice(bestK + 1, 1);
  }
  var rows = clusters.map(function (cl, idx) {
    var sum = 0;
    cl.forEach(function (v) { sum += v; });
    return { slot: idx + 1, cy: sum / cl.length };
  });
  rows.forEach(function (r) {
    var m = calibrate(r.cy);
    if (m) r.slot = m;
  });
  for (var i = 1; i < rows.length; i++) {
    if (rows[i].slot <= rows[i - 1].slot) {
      rows.forEach(function (r, j) { r.slot = j + 1; });
      break;
    }
  }
  return rows;
}
/* 行级锚点（v2.4.4）：Tesseract 的 data.lines 每行文本是完整的，“[6-17周]”不会像词
   级那样被拆成 “[6-17”+“周]” 两个词。取含周次模式的行做锚点，以行 bbox 的 cy 聚类；
   slot 校准用行文本里的 [a-b节]（行文本完整，校准比词级更稳）。行级锚点少于 5 个时
   返回空，由分发器回退词级锚点。 */
function detectOcrRowsByLineAnchors(lines, cols) {
  if (!cols.length || !lines || !lines.length) return [];
  var headerCy = Math.min.apply(null, cols.map(function (c) { return c.cy; }));
  var firstX = cols[0].x0, lastX = cols[cols.length - 1].x1;
  var anchors = [];
  lines.forEach(function (ln) {
    var t = String(ln.text || '');
    var b = ln.bbox || { x0: 0, x1: 0, y0: 0, y1: 0 };
    var cy = (b.y0 + b.y1) / 2;
    if (cy <= headerCy + 5) return;
    if (b.x1 <= firstX) return;
    if (b.x0 >= lastX) return;
    if (!/\d+\s*[-~～]\s*\d+\s*周/.test(t)) return;
    anchors.push({ cy: cy, text: t });
  });
  if (anchors.length < 5) return [];
  anchors.sort(function (a, b) { return a.cy - b.cy; });
  var cys = anchors.map(function (a) { return a.cy; });
  return clusterAnchorCys(cys, function (cy) {
    var firsts = [];
    anchors.forEach(function (a) {
      if (Math.abs(a.cy - cy) > 45) return;
      var re = /\[?\s*(\d+)\s*[-~～]\s*(\d+)\s*节/g, m;
      while ((m = re.exec(a.text))) firsts.push(+m[1]);
    });
    if (!firsts.length) return 0;
    firsts.sort(function (a, b) { return a - b; });
    var f = firsts[Math.floor(firsts.length / 2)];
    return f === 1 ? 1 : f === 3 ? 2 : f === 5 ? 3 : f === 7 ? 4 : f === 9 ? 5 : 0;
  });
}
function detectOcrRowsByAnchors(words, cols) {
  var headerCy = Math.min.apply(null, cols.map(function (c) { return c.cy; }));
  var firstX = cols[0].x0, lastX = cols[cols.length - 1].x1;
  var anchors = [];
  words.forEach(function (w) {
    var t = String(w.text).trim();
    var b = w.bbox || { x0: 0, x1: 0, y0: 0, y1: 0 };
    var cy = (b.y0 + b.y1) / 2;
    if (cy <= headerCy + 5) return; // 表头行及以上不要
    if (b.x1 <= firstX) return; // 最左列（行标区）不要
    if (b.x0 >= lastX) return; // 表格以右不要
    if (!/\d+\s*[-~～]\s*\d+\s*周/.test(t)) return;
    anchors.push({ cy: cy, text: t });
  });
  if (anchors.length < 5) return [];
  anchors.sort(function (a, b) { return a.cy - b.cy; });
  var cys = anchors.map(function (a) { return a.cy; });
  return clusterAnchorCys(cys, function (cy) {
    var firsts = [];
    words.forEach(function (w) {
      var b = w.bbox || { x0: 0, x1: 0, y0: 0, y1: 0 };
      if (Math.abs((b.y0 + b.y1) / 2 - cy) > 45) return;
      var m = String(w.text).match(/\[?\s*(\d+)\s*[-~～]\s*(\d+)\s*节/);
      if (m) firsts.push(+m[1]);
    });
    if (!firsts.length) return 0;
    firsts.sort(function (a, b) { return a - b; });
    var f = firsts[Math.floor(firsts.length / 2)];
    return f === 1 ? 1 : f === 3 ? 2 : f === 5 ? 3 : f === 7 ? 4 : f === 9 ? 5 : 0;
  });
}
/* 一维切分（主规则）：已排序的 cy，相邻间隔超过中位间隔 2 倍处切。中位间隔为 0 时
   （同行锚点 cy 完全相同）阈值为 0，任意正间隔都切——同行不切、跨行必切，仍然正确。 */
function splitByMedianGap(cys) {
  var diffs = [];
  for (var i = 1; i < cys.length; i++) diffs.push(cys[i] - cys[i - 1]);
  diffs.sort(function (a, b) { return a - b; });
  var med = diffs[Math.floor(diffs.length / 2)];
  var thr = med * 2;
  var clusters = [[cys[0]]];
  for (var j = 1; j < cys.length; j++) {
    if (cys[j] - cys[j - 1] > thr) clusters.push([cys[j]]);
    else clusters[clusters.length - 1].push(cys[j]);
  }
  return clusters;
}
/* 一维切分（备选）：锚点稀疏时中位间隔会退化成行距、主规则切不出簇。找排序后间隔的最大
   跳变（后值 / 前值 > 3），在跳变处切；切分点须在 1..4 个之间才有效。 */
function splitByBiggestJump(cys) {
  var diffs = [];
  for (var i = 1; i < cys.length; i++) diffs.push(cys[i] - cys[i - 1]);
  var s = diffs.slice().sort(function (a, b) { return a - b; });
  var bestI = -1, bestRatio = 3;
  for (var i = 1; i < s.length; i++) {
    var r = s[i] / Math.max(s[i - 1], 1);
    if (r > bestRatio) { bestRatio = r; bestI = i; }
  }
  if (bestI < 0) return null;
  var thr = s[bestI], nCuts = 0;
  diffs.forEach(function (d) { if (d >= thr) nCuts++; });
  if (nCuts < 1 || nCuts > 4) return null;
  var clusters = [[cys[0]]];
  for (var j = 1; j < cys.length; j++) {
    if (cys[j] - cys[j - 1] >= thr) clusters.push([cys[j]]);
    else clusters[clusters.length - 1].push(cys[j]);
  }
  return clusters;
}
/* 行检测回退：左侧「一..五」（含「第X」写法）认出 ≥2 个就用中位纵向间距外推补齐其余行，
   凑满 5 行；认出少于 2 个仍返回空（原逻辑）。 */
function detectOcrRowsByLabels(words, cols) {
  if (!cols.length) return [];
  var firstX = cols[0].x0;
  var found = {};
  words.forEach(function (w) {
    var t = String(w.text).trim();
    var b = w.bbox || { x0: 0, x1: 0, y0: 0, y1: 0 };
    if (b.x1 > firstX) return; // 只看最左列
    var m = t.match(/^([一二三四五])$/);
    if (m && found[m[1]] == null) found[m[1]] = (b.y0 + b.y1) / 2;
    var m2 = t.match(/^第([一二三四五])/);
    if (m2 && found[m2[1]] == null) found[m2[1]] = (b.y0 + b.y1) / 2;
  });
  var order = ['一', '二', '三', '四', '五'];
  var known = [];
  order.forEach(function (n, i) {
    if (found[n] != null) known.push({ slot: i + 1, cy: found[n] });
  });
  if (known.length < 2) return [];
  if (known.length === 5) return known;
  var gaps = [];
  for (var i = 1; i < known.length; i++) {
    var d = known[i].slot - known[i - 1].slot;
    if (d > 0) gaps.push((known[i].cy - known[i - 1].cy) / d);
  }
  gaps.sort(function (a, b) { return a - b; });
  var step = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 0;
  if (!(step > 0)) return [];
  var rows = known.slice();
  order.forEach(function (n, i) {
    var sl = i + 1, has = false;
    rows.forEach(function (r) { if (r.slot === sl) has = true; });
    if (has) return;
    var anchor = null, bestD = 1e9;
    known.forEach(function (r) { var dd = Math.abs(r.slot - sl); if (dd < bestD) { bestD = dd; anchor = r; } });
    if (!anchor) return;
    rows.push({ slot: sl, cy: anchor.cy + step * (sl - anchor.slot) });
  });
  rows.sort(function (a, b) { return a.slot - b.slot; });
  return rows.length === 5 ? rows : [];
}
function groupOcrWords(words, cols, rows) {
  var headerCy = Math.min.apply(null, cols.map(function (c) { return c.cy; }));
  var colGap = cols.length > 1 ? (cols[1].cx - cols[0].cx) : 120;
  var rowGap = rows.length > 1 ? Math.abs(rows[1].cy - rows[0].cy) : 90;
  var colTol = colGap * 0.6, rowTol = rowGap * 0.6;
  var cells = {};
  words.forEach(function (w) {
    var t = String(w.text).trim();
    if (!t) return;
    var b = w.bbox || { x0: 0, x1: 0, y0: 0, y1: 0 };
    var cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
    if (/^星期[一二三四五六日]$/.test(t)) return; // 表头
    if (cy < headerCy - 10) return; // 表头以上的标题行
    if (b.x1 <= cols[0].x0 && /^[一二三四五]$/.test(t)) return; // 行标
    /* 列归属：落在多个列扩展范围的重叠区时取中心最近的列（原逻辑是“最后一个匹配的列
       胜出”，会把格子右沿的词错分到下一列，如 '(I)' 飘到周二格、'单周][3-4节]' 飘到周日格）。 */
    var col = null, bestD = 1e9;
    cols.forEach(function (c) {
      if (cx >= c.x0 - colTol && cx <= c.x1 + colTol) {
        var d = Math.abs(cx - c.cx);
        if (d < bestD) { bestD = d; col = c; }
      }
    });
    if (!col) {
      cols.forEach(function (c) { var d = Math.abs(cx - c.cx); if (d < bestD) { bestD = d; col = c; } });
      if (!col || bestD > colTol) return;
    }
    var row = null, bestD2 = 1e9;
    rows.forEach(function (r) { var d = Math.abs(cy - r.cy); if (d < bestD2) { bestD2 = d; row = r; } });
    if (!row || bestD2 > rowTol) return;
    var key = col.weekday + '-' + row.slot;
    cells[key] = cells[key] || [];
    cells[key].push({ text: t, x: b.x0, y: b.y0, h: Math.max(b.y1 - b.y0, 1) });
  });
  var out = {};
  Object.keys(cells).forEach(function (key) {
    var ws = cells[key].sort(function (a, b) { return a.y - b.y || a.x - b.x; });
    var lines = [];
    ws.forEach(function (w) {
      var line = null;
      lines.forEach(function (l) { if (Math.abs(l.y - w.y) <= Math.max(8, w.h * 0.6)) line = l; });
      if (!line) { line = { y: w.y, words: [] }; lines.push(line); }
      line.words.push(w);
    });
    out[key] = lines.map(function (l) {
      return l.words.sort(function (a, b) { return a.x - b.x; }).map(function (w) { return w.text; }).join(' ');
    }).join('\n');
  });
  return out;
}
function parseOcrCell(text, weekday, slotFromRow) {
  var lines = String(text || '').split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
  if (!lines.length || !weekday) return null;
  var joined = lines.join(' ');
  /* 周次：先严格匹配，失败再放宽（数字与“周”之间允许夹一个杂字，如真实碎片
     “[5-19 本 周”）；但仍要求末尾是“周”，不会把“[5-6节]”误当周次。周次标
     签统一归一化成 “a-b周”，不带杂字。 */
  var wm = joined.match(/(\d+)\s*[-~～]\s*(\d+)\s*周/) || joined.match(/(\d+)\s*[-~～]\s*(\d+)\s*.?\s*周/);
  var weeksLabel = '';
  if (wm) {
    weeksLabel = wm[1] + '-' + wm[2] + '周';
    if (/单周/.test(joined)) weeksLabel += '（单周）';
    else if (/双周/.test(joined)) weeksLabel += '（双周）';
  } else {
    var single = joined.match(/(\d+)\s*周/);
    if (single) weeksLabel = single[0];
  }
  var slot = slotFromRow || 0;
  var sm = joined.match(/\[?\s*(\d+)\s*[-~～]\s*(\d+)\s*节\]?/) || joined.match(/\[?\s*(\d+)\s*[-~～]\s*(\d+)\s*.?\s*节/);
  var hasSlotPattern = !!sm;
  if (sm) {
    var first = +sm[1];
    slot = first === 1 ? 1 : first === 3 ? 2 : first === 5 ? 3 : first === 7 ? 4 : first === 9 ? 5 : slot;
  }
  var room = '';
  lines.forEach(function (ln) { if (!room && /[A-Z]\d/.test(ln)) room = ln; });
  var clean = lines.filter(function (ln) { return !/[A-Z]\d/.test(ln); }).map(function (ln) {
    /* 只清方括号段和裸写的周次/节次，别贪到前面的教师名。
       旧正则 /\[?[^\]]*周/ 会从行首一路吃到“周”，把同行的教师名也清掉
       （教师和周次在同一行是常态），导致解析出的课全没教师。
       末尾再清残留的孤括号（如被截断的 “[18-19周” 清完剩的 “[”）。
       周次/节次清理同样放宽一个杂字（如“5-19 本 周”），与上面匹配口径一致。 */
    return ln.replace(/\[[^\]]*\]/g, '').replace(/\d+\s*[-~～]\s*\d+\s*.?\s*周/g, '').replace(/\d+\s*[-~～]\s*\d+\s*.?\s*节/g, '').replace(/[（(]单周[）)]|[（(]双周[）)]|单周|双周/g, '').replace(/[\[\]]/g, '').trim();
  }).filter(Boolean);
  /* 课程名：取第一行含连续 ≥4 个汉字的清理行（旧逻辑固定取 clean[0]，格子第一行
     是碎片时会把碎片当名）；没有则退回 clean[0]。 */
  var name = '';
  clean.forEach(function (ln) { if (!name && /[\u4e00-\u9fa5]{4,}/.test(ln)) name = ln; });
  if (!name) name = clean[0] || '';
  var teacher = '';
  if (clean.length > 1 && /^[\u4e00-\u9fa5]{2,4}$/.test(clean[1])) teacher = clean[1];
  if (!teacher) {
    /* 兜底（v2.4.5）：教师常和教室同行（如“张晓丽 K1-505”）被教室过滤整行清掉，
       或与周次粘在一行，clean[1] 拿不到。直接在 joined 里找周次括号前紧邻的
       2–4 字中文名。名字前须是非中文字符（行首或空格），否则 {2,4} 贪婪匹配会从
       课程名尾部多吞一个字（如把“基础张晓丽”当成教师）；取到的名若是课程名本身
       或其子串则不要。周次匹配口径与上面一致（放宽一个杂字）。 */
    var tm = joined.match(/(?:^|[^\u4e00-\u9fa5])([\u4e00-\u9fa5]{2,4})\s*[\[\(]?\s*\d+\s*[-~～]\s*\d+\s*.?\s*周/);
    if (tm && tm[1] !== name && name.indexOf(tm[1]) < 0) teacher = tm[1];
  }
  if (!name) return null;
  if (!weeksLabel) {
    /* 部分行晋升（v2.4.6）：有课程名模样（连续 ≥4 汉字）且有节次模式或教室，但
       周次实在取不到时，不再丢进没认出来的行，而是作为核对行返回、周次留空待
       用户填（核对列表里该行会标周次未填，保存时自动跳过未填周次的行，与“加一
       行空白”的空周次行同一套处理）。纯符号碎片（汉字不足 4 个连续）仍进没认
       出来的行。 */
    if (/[\u4e00-\u9fa5]{4,}/.test(name) && (hasSlotPattern || room) && slot) {
      return makeImportRow({ name: name, teacher: teacher, room: room, weekday: weekday, slot: slot, weeksText: '' });
    }
    return null;
  }
  if (!slot) return null;
  return makeImportRow({ name: name, teacher: teacher, room: room, weekday: weekday, slot: slot, weeksText: weeksLabel });
}

/* ---------- 保存 / 导出 / 本地班级管理 ---------- */
function slugOf(name) {
  return String(name || '').trim().toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^\w\u4e00-\u9fa5-]+/g, '')
    .replace(/-+/g, '-').replace(/^-|-$/g, '') || 'banji';
}
function buildLocalTimetable(className, rows) {
  var courses = [];
  var minWeek = 99, maxWeek = 0;
  rows.forEach(function (row, i) {
    var p = periodOf(row.slot);
    row.weeks.forEach(function (w) { if (w < minWeek) minWeek = w; if (w > maxWeek) maxWeek = w; });
    courses.push({
      id: 'c' + (i + 1),
      name: row.name,
      teacher: row.teacher,
      room: row.room,
      roomShort: roomShortOf(row.room),
      weekday: row.weekday,
      slot: row.slot,
      periods: p.periods.slice(),
      start: p.start,
      end: p.end,
      weeks: row.weeks.slice().sort(function (a, b) { return a - b; }),
      weeksLabel: row.weeksLabel
    });
  });
  if (!courses.length) return null;
  if (minWeek === 99) { minWeek = 1; maxWeek = 19; }
  return {
    meta: {
      school: '漯河食品工程职业大学',
      college: '',
      grade: '',
      major: '',
      className: className,
      semester: '2026-2027学年第一学期',
      week1Start: '2026-09-07',
      weeksCovered: [minWeek, maxWeek],
      source: '本地导入（图片 / 手动 / Excel），请核对'
    },
    periods: DEFAULT_PERIODS.map(function (p) {
      return { slot: p.slot, periods: p.periods.slice(), label: p.label, start: p.start, end: p.end };
    }),
    courses: courses
  };
}
function validImportRows() {
  return importRows.filter(function (r) { return r.name && r.weeks && r.weeks.length; });
}
function saveImportedClass() {
  var className = $('#import-class-name').value.trim();
  if (!className) { alert('请先填班级名'); return; }
  var valid = validImportRows();
  if (!valid.length) { alert('核对列表里没有能保存的课：每门课都要有课程名和正确的周次'); return; }
  if (valid.length !== importRows.length) {
    if (!confirm('有 ' + (importRows.length - valid.length) + ' 行缺少课程名或周次，保存时会跳过这些行，继续吗？')) return;
  }
  var data = buildLocalTimetable(className, valid);
  var id = 'local-' + slugOf(className);
  var existing = null;
  LOCAL_CLASSES.forEach(function (c) { if (c.id === id) existing = c; });
  if (existing) {
    if (!confirm('本地已经有一个「' + className + '」，要覆盖它吗？')) return;
    existing.data = data;
  } else {
    LOCAL_CLASSES.push({ id: id, name: className, data: data });
  }
  saveLocalClasses();
  renderClassSelect();
  renderLocalClassList();
  loadClass(id).then(function () {
    switchView('schedule');
    alert('已保存并切换到「' + className + '」');
  });
}
function exportImportedJSON() {
  var className = $('#import-class-name').value.trim() || 'banji';
  var valid = validImportRows();
  if (!valid.length) { alert('核对列表是空的，没什么可导出'); return; }
  var data = buildLocalTimetable(className, valid);
  var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'timetable-' + slugOf(className) + '.json';
  a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
}
function renderLocalClassList() {
  var list = $('#local-class-list');
  if (!LOCAL_CLASSES.length) {
    list.innerHTML = '<div class="empty">还没有本地导入的班级。</div>';
    return;
  }
  list.innerHTML = LOCAL_CLASSES.map(function (c) {
    var n = c.data && c.data.courses ? c.data.courses.length : 0;
    return '<div class="item"><div class="item-top"><div class="item-title">' + esc(c.name) + '</div>' +
      '<span class="pill">' + n + ' 门课</span></div>' +
      '<div class="item-actions">' +
      '<button class="btn" type="button" data-local-view="' + esc(c.id) + '">切换到这个班</button>' +
      '<button class="btn btn-danger" type="button" data-local-del="' + esc(c.id) + '">删除</button></div></div>';
  }).join('');
}
function deleteLocalClass(id) {
  var target = null;
  LOCAL_CLASSES.forEach(function (c) { if (c.id === id) target = c; });
  if (!target) return;
  if (!confirm('确定删除本地班级「' + target.name + '」吗？这台手机上的这个课表就没了。')) return;
  LOCAL_CLASSES = LOCAL_CLASSES.filter(function (c) { return c.id !== id; });
  saveLocalClasses();
  renderClassSelect();
  renderLocalClassList();
  if (currentClassId === id) clearClass();
}

/* ---------- 导入页切换 / 渲染 ---------- */
function switchImportTab(name) {
  $$('#import-subtabs .subtab').forEach(function (b) {
    b.classList.toggle('active', b.getAttribute('data-import-tab') === name);
  });
  ['image', 'manual', 'excel'].forEach(function (n) {
    var panel = $('#import-tab-' + n);
    if (panel) panel.hidden = (n !== name);
  });
}
function renderImport() {
  renderReviewList();
  renderLocalClassList();
}

/* ---------- 启动 ---------- */
function init() {
  updateHeaderDate();
  viewWeek = currentWeek;
  loadDB();
  loadLocalClasses();
  bindEvents();
  setInterval(renderToday, 60000); // 每分钟刷新今日倒计时（无班级时只刷新欢迎卡）
  fetch('data/classes.json')
    .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
    .then(function (data) { CLASSES = (data && data.classes) || []; })
    .catch(function () {
      // classes.json 读不到时只用来解析「已保存」的班级 id，不再给新访客自动选班
      CLASSES = [{ id: '2026-dianshang-2', name: '2026级电子商务本科2班', file: 'timetable-2026-dianshang-2.json' }];
    })
    .then(function () {
      renderClassSelect();
      var saved = null;
      try { saved = localStorage.getItem(LS_CLASS_KEY); } catch (e) { /* 忽略 */ }
      if (saved && findClass(saved)) {
        // 老用户：直接进已保存的班
        return loadClass(saved).catch(function () {
          renderAll(); // classLoadFailed 已置位，今日 / 课表显示加载失败提示
        });
      }
      // 新访客：不默认任何班，显示欢迎卡 / 选班提示
      var sub = $('#brand-sub');
      if (sub) sub.textContent = '漯河食品工程职业大学';
      fillCourseSelects();
      renderAll();
    });
}
document.addEventListener('DOMContentLoaded', init);
