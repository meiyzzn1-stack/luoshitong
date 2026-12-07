/* 漯食通 v1 · 纯前端，无后端，数据只存 localStorage */
'use strict';

var LS_KEY = 'luoshitong_v1';
var TT = null;          // 课表数据 (data/timetable.json)
var DB = null;
var viewWeek = null;    // 课表当前查看的周次
var currentWeek = null;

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
  if (!TT) { el.innerHTML = '<div class="card"><p class="muted">课表数据加载中…</p></div>'; return; }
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

  var badge = $('#badge-hw');
  if (pending > 0) { badge.hidden = false; badge.textContent = pending; }
  else { badge.hidden = true; }
}

/* ---------- 课表 ---------- */
function renderSchedule() {
  var grid = $('#schedule-grid');
  if (!TT) { grid.innerHTML = '<div class="card"><p class="muted">课表数据加载失败：请用本地服务器打开（python3 -m http.server），不要直接双击文件。</p></div>'; return; }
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
      var list = coursesAt(wd, p.slot);
      if (!list.length) { html += '<div class="grid-cell empty-cell"></div>'; continue; }
      var cell = list.map(function (c) {
        var active = isActive(c, week);
        var tag = active ? '' : '<span class="ctag">' + (c.weeksLabel.indexOf('单') !== -1 ? '单周' : c.weeksLabel.indexOf('双') !== -1 ? '双周' : '本周停课') + '</span>';
        return '<div class="' + (active ? '' : 'dim') + '" data-course="' + c.id + '">' +
          '<div class="cname">' + esc(c.name) + '</div>' +
          '<div class="cmeta">' + esc(c.roomShort || c.room || '') + (c.teacher ? ' · ' + esc(c.teacher) : '') + '</div>' + tag + '</div>';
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
  var host = $('#view-life');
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
  host.insertBefore(card, host.children[1]);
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

/* ---------- 切换 / 渲染 ---------- */
function renderAll() {
  renderToday(); renderSchedule(); renderHomework(); renderGrades(); renderParcels(); renderPower(); renderWash();
}
function switchView(name) {
  $$('.view').forEach(function (v) { v.classList.toggle('active', v.id === 'view-' + name); });
  $$('#tabbar button').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-view') === name); });
  if (name === 'today') renderToday();
  if (name === 'schedule') renderSchedule();
  if (name === 'life') { renderPower(); renderWash(); }
  window.scrollTo(0, 0);
}

function fillCourseSelects() {
  var names = courseNames();
  ['#hw-course', '#grade-course'].forEach(function (sel) {
    $(sel).innerHTML = names.map(function (n) { return '<option>' + esc(n) + '</option>'; }).join('') +
      '<option>其他</option>';
  });
}

function bindEvents() {
  $$('#tabbar button').forEach(function (b) {
    b.addEventListener('click', function () { switchView(b.getAttribute('data-view')); });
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
}

/* ---------- 启动 ---------- */
function init() {
  var now = new Date();
  currentWeek = weekOf(now);
  viewWeek = currentWeek;
  var wdNames = ['日', '一', '二', '三', '四', '五', '六'];
  $('#header-date').textContent = fmtDate(now) + ' 星期' + wdNames[now.getDay()] + ' · 第 ' + currentWeek + ' 周';
  loadDB();
  bindEvents();
  fetch('data/timetable.json')
    .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
    .then(function (data) {
      TT = data;
      fillCourseSelects();
      renderAll();
      setInterval(renderToday, 60000); // 每分钟刷新今日倒计时
    })
    .catch(function () {
      renderAll();
      $('#schedule-grid').innerHTML = '<div class="card"><p class="muted">课表数据加载失败：请用本地服务器打开（python3 -m http.server），不要直接双击文件。</p></div>';
    });
}
document.addEventListener('DOMContentLoaded', init);
