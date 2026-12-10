/* 漯食通 v2.7.0 · 纯前端，无后端，数据只存 localStorage；新手引导 + 多班级 + 课表导入 + 洗衣 + 趣智校园设备 + 创作者中心 */
'use strict';

var LS_KEY = 'luoshitong_v1';
var LS_CLASS_KEY = 'luoshitong_class';
var LS_LOCAL_CLASSES_KEY = 'luoshitong_local_classes';
var LS_ONBOARDING_KEY = 'luoshitong_onboarding_v1';
var TT = null;          // 当前选中班级的课表数据
var DB = null;
var viewWeek = null;    // 课表当前查看的周次
var currentWeek = null;
var CLASSES = [];       // 仓库里的班级 (data/classes.json)
var ONBOARDING_CATALOG = { classCount: 20, grade: '2026级', colleges: [] };
var LOCAL_CLASSES = []; // 本地导入的班级 [{id, name, data}]
var currentClassId = null;
var classLoadFailed = false;
var currentViewName = 'today';
var authorReturnView = 'today'; // 已选的班课表文件加载失败时为 true（这时才显示加载失败提示）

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
function greetingText(date) {
  var hour = (date || new Date()).getHours();
  if (hour < 6) return '夜深了';
  if (hour < 11) return '上午好';
  if (hour < 14) return '中午好';
  if (hour < 18) return '下午好';
  return '晚上好';
}

/* ---------- 数据 ---------- */
function defaultDB() {
  return {
    homework: [],
    grades: [],
    parcels: [],
    power: {
      balance: null, threshold: 20,
      log: []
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
var WEEK1 = new Date(2026, 7, 31); // 2026-08-31 第 1 周
// 本校固定节次时间（导入新班级时默认沿用）
var DEFAULT_PERIODS = [
  { slot: 1, periods: [1, 2], label: '第一、二节', start: '08:20', end: '09:50' },
  { slot: 2, periods: [3, 4], label: '第三、四节', start: '10:10', end: '11:50' },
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
  return effectiveCourses().filter(function (c) { return c.weekday === weekday && c.slot === slot; });
}
function isActive(c, week) { return c.weeks.indexOf(week) !== -1; }
function courseNames() {
  var seen = {}, out = [];
  effectiveCourses().forEach(function (c) { if (!seen[c.name]) { seen[c.name] = 1; out.push(c.name); } });
  return out;
}


/* ---------- v2.7.0 第一批：节假日/学期、课程覆盖层、倒计时便签、电费趋势、主题与面板排序 ---------- */
var LS_COURSE_EDITS_KEY = 'luoshitong_course_edits';
var LS_NOTES_KEY = 'luoshitong_notes';
var LS_POWER_HISTORY_KEY = 'luoshitong_power_history';
var LS_THEME_KEY = 'luoshitong_theme';
var LS_PANEL_ORDER_KEY = 'luoshitong_panel_order';
var LS_SEMESTER_START_KEY = 'luoshitong_semester_start';
var DEFAULT_WEEK1_KEY = '2026-08-31';

/* 2026 年法定节假日与调休（国务院办公厅国办发明电〔2025〕7号口径）；
   2027 年安排尚未公布，暂只内置到 2026 年底，公布后再补。 */
var HOLIDAY_RANGES_2026 = [
  ['2026-01-01', '2026-01-03', '元旦'],
  ['2026-02-15', '2026-02-23', '春节'],
  ['2026-04-04', '2026-04-06', '清明节'],
  ['2026-05-01', '2026-05-05', '劳动节'],
  ['2026-06-19', '2026-06-21', '端午节'],
  ['2026-09-25', '2026-09-27', '中秋节'],
  ['2026-10-01', '2026-10-07', '国庆节']
];
var WORKDAY_MAKEUP_2026 = ['2026-01-04', '2026-02-14', '2026-02-28', '2026-05-09', '2026-09-20', '2026-10-10'];
function dateKey(d) {
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}
function parseDateKey(key) {
  var p = String(key || '').split('-');
  if (p.length !== 3) return null;
  var d = new Date(+p[0], +p[1] - 1, +p[2]);
  return isNaN(d.getTime()) ? null : d;
}
function holidayInfo(date) {
  var key = dateKey(date);
  if (WORKDAY_MAKEUP_2026.indexOf(key) !== -1) return { mark: '班', name: '调休上班' };
  for (var i = 0; i < HOLIDAY_RANGES_2026.length; i++) {
    var r = HOLIDAY_RANGES_2026[i];
    if (key >= r[0] && key <= r[1]) return { mark: '休', name: r[2] };
  }
  return null;
}
function holidayPillHtml(date) {
  var info = holidayInfo(date);
  if (!info) return '';
  return ' <span class="pill' + (info.mark === '班' ? ' overdue' : ' done') + '" title="' + esc(info.name) + '">' + info.mark + '</span>';
}
function semesterStartKey() {
  try {
    var v = localStorage.getItem(LS_SEMESTER_START_KEY);
    if (v && parseDateKey(v)) return v;
  } catch (e) { /* 忽略 */ }
  return '';
}
function applySemesterStart() {
  var key = semesterStartKey();
  if (key) WEEK1 = parseDateKey(key);
  return key;
}
function setSemesterStart(key) {
  try {
    if (key) localStorage.setItem(LS_SEMESTER_START_KEY, key);
    else localStorage.removeItem(LS_SEMESTER_START_KEY);
  } catch (e) { /* 忽略 */ }
  if (key) WEEK1 = parseDateKey(key);
  else if (TT && TT.meta && TT.meta.week1Start && parseDateKey(TT.meta.week1Start)) WEEK1 = parseDateKey(TT.meta.week1Start);
  else WEEK1 = parseDateKey(DEFAULT_WEEK1_KEY);
  updateHeaderDate();
  viewWeek = currentWeek;
  renderAll();
}

/* ----- 课程覆盖层：增删改只存本地，不改仓库课表 JSON ----- */
function loadCourseEdits() {
  try {
    var raw = localStorage.getItem(LS_COURSE_EDITS_KEY);
    var data = raw ? JSON.parse(raw) : null;
    if (data && typeof data === 'object' && data.byClass && typeof data.byClass === 'object') return data;
  } catch (e) { /* 损坏则重置 */ }
  return { byClass: {} };
}
function saveCourseEdits(data) {
  try { localStorage.setItem(LS_COURSE_EDITS_KEY, JSON.stringify(data)); } catch (e) { alert('本地存储已满，保存失败'); }
}
function classCourseEdits(create) {
  var all = loadCourseEdits();
  var id = currentClassId || '_none';
  if (!all.byClass[id]) {
    if (!create) return { all: all, entry: { added: [], edited: {}, deleted: [], log: [] } };
    all.byClass[id] = { added: [], edited: {}, deleted: [], log: [] };
  }
  var entry = all.byClass[id];
  if (!Array.isArray(entry.added)) entry.added = [];
  if (!entry.edited || typeof entry.edited !== 'object') entry.edited = {};
  if (!Array.isArray(entry.deleted)) entry.deleted = [];
  if (!Array.isArray(entry.log)) entry.log = [];
  return { all: all, entry: entry };
}
function effectiveCourses() {
  if (!TT || !Array.isArray(TT.courses)) return [];
  var entry = classCourseEdits(false).entry;
  var out = [];
  TT.courses.forEach(function (c) {
    if (entry.deleted.indexOf(c.id) !== -1) return;
    out.push(entry.edited[c.id] || c);
  });
  entry.added.forEach(function (c) { out.push(c); });
  return out;
}
function logCourseEdit(entry, type, name) {
  entry.log.unshift({ time: new Date().toISOString(), type: type, name: name || '' });
  entry.log = entry.log.slice(0, 100);
}
function afterCourseEdit() {
  fillCourseSelects();
  renderSchedule();
  renderToday();
}
function courseFromForm(id) {
  var name = ($('#ce-name').value || '').trim();
  var weeksText = ($('#ce-weeks').value || '').trim();
  var parsed = parseWeeksText(weeksText);
  if (!name) { alert('先填课程名'); return null; }
  if (!parsed.weeks.length) { alert('周次没看懂，写成 6-17、5-19单周 或 每周'); return null; }
  var slot = +$('#ce-slot').value || 1;
  var period = periodOf(slot);
  var room = ($('#ce-room').value || '').trim();
  return {
    id: id || ('local-' + uid()),
    name: name,
    teacher: ($('#ce-teacher').value || '').trim(),
    room: room,
    roomShort: roomShortOf(room),
    weekday: +$('#ce-weekday').value || 1,
    slot: slot,
    periods: period.periods.slice(),
    start: period.start,
    end: period.end,
    weeks: parsed.weeks,
    weeksLabel: parsed.label || weeksText
  };
}
function courseEditModal(course) {
  var c = course || { name: '', teacher: '', room: '', weekday: 1, slot: 1, weeksLabel: '' };
  showModal(
    '<h3>' + (course ? '编辑课程' : '新增课程') + '</h3>' +
    '<label>课程名<input id="ce-name" type="text" value="' + esc(c.name) + '" placeholder="例如：电子商务基础"></label>' +
    '<div class="form-row"><label>教师<input id="ce-teacher" type="text" value="' + esc(c.teacher || '') + '"></label>' +
    '<label>教室<input id="ce-room" type="text" value="' + esc(c.room || '') + '"></label></div>' +
    '<div class="form-row"><label>星期<select id="ce-weekday">' + weekdayOptions(c.weekday) + '</select></label>' +
    '<label>时段<select id="ce-slot">' + slotOptions(c.slot) + '</select></label></div>' +
    '<label>周次<input id="ce-weeks" type="text" value="' + esc(c.weeksLabel || '') + '" placeholder="如 6-17、5-19单周、每周"></label>' +
    '<p class="hint">改动只存在这台手机上（覆盖层），不改仓库里的原始课表。</p>' +
    '<div class="btn-row"><button class="btn btn-primary" id="ce-save" type="button">保存</button>' +
    (course ? '<button class="btn btn-danger" id="ce-delete" type="button">删除这门课</button>' : '') +
    '<button class="btn" onclick="closeModal()" type="button">取消</button></div>'
  );
  $('#ce-save').addEventListener('click', function () {
    var next = courseFromForm(course ? course.id : null);
    if (!next) return;
    var pack = classCourseEdits(true);
    var entry = pack.entry;
    if (!course) {
      entry.added.push(next);
      logCourseEdit(entry, '新增', next.name);
    } else if (String(course.id).indexOf('local-') === 0) {
      entry.added = entry.added.map(function (x) { return x.id === course.id ? next : x; });
      logCourseEdit(entry, '修改', next.name);
    } else {
      entry.edited[course.id] = next;
      entry.deleted = entry.deleted.filter(function (id) { return id !== course.id; });
      logCourseEdit(entry, '修改', next.name);
    }
    saveCourseEdits(pack.all);
    closeModal();
    afterCourseEdit();
  });
  var del = $('#ce-delete');
  if (del) del.addEventListener('click', function () {
    if (!confirm('确定删除「' + course.name + '」吗？只删这台手机上的显示，可一键恢复原始课表。')) return;
    var pack = classCourseEdits(true);
    var entry = pack.entry;
    if (String(course.id).indexOf('local-') === 0) {
      entry.added = entry.added.filter(function (x) { return x.id !== course.id; });
    } else {
      delete entry.edited[course.id];
      if (entry.deleted.indexOf(course.id) === -1) entry.deleted.push(course.id);
    }
    logCourseEdit(entry, '删除', course.name);
    saveCourseEdits(pack.all);
    closeModal();
    afterCourseEdit();
  });
}
var scheduleToolsOpen = '';
function renderScheduleTools() {
  var box = $('#schedule-tools');
  if (!box) return;
  if (!TT) { box.innerHTML = ''; return; }
  var entry = classCourseEdits(false).entry;
  var changed = entry.added.length + Object.keys(entry.edited).length + entry.deleted.length;
  var extra = '';
  if (scheduleToolsOpen === 'log') {
    extra = entry.log.length
      ? entry.log.map(function (r) {
          return '<div class="log-row"><span><b>' + esc(r.type) + ' · ' + esc(r.name) + '</b><small>' + esc(fmtDateTime(r.time)) + '</small></span></div>';
        }).join('')
      : '<div class="empty">还没有异动记录。</div>';
  } else if (scheduleToolsOpen === 'all') {
    extra = effectiveCourses().slice().sort(function (a, b) {
      return a.weekday - b.weekday || a.slot - b.slot;
    }).map(function (c) {
      return '<div class="log-row"><span><b>' + esc(c.name) + '</b><small>周' + '一二三四五六日'[c.weekday - 1] +
        ' · 第' + c.periods[0] + '–' + c.periods[1] + '节 · ' + esc(c.weeksLabel || '') + '</small></span>' +
        '<button class="btn btn-small" data-ce-edit="' + esc(c.id) + '" type="button">编辑</button></div>';
    }).join('');
  }
  box.innerHTML =
    '<div class="card"><h2>课表调整</h2>' +
    '<p class="muted">调课、加课、删课都只改这台手机上的显示' + (changed ? '（已调整 ' + changed + ' 处）' : '') + '，原始课表不动。</p>' +
    '<div class="btn-row">' +
    '<button class="btn btn-primary" id="ce-add" type="button">＋ 新增课程</button>' +
    '<button class="btn" id="ce-all" type="button">全部课程</button>' +
    '<button class="btn" id="ce-log" type="button">异动记录（' + entry.log.length + '）</button>' +
    (changed ? '<button class="btn btn-danger" id="ce-restore" type="button">恢复原始课表</button>' : '') +
    '</div>' + (extra ? '<div class="history-list">' + extra + '</div>' : '') + '</div>';
  $('#ce-add').addEventListener('click', function () { courseEditModal(null); });
  $('#ce-all').addEventListener('click', function () {
    scheduleToolsOpen = scheduleToolsOpen === 'all' ? '' : 'all';
    renderScheduleTools();
  });
  $('#ce-log').addEventListener('click', function () {
    scheduleToolsOpen = scheduleToolsOpen === 'log' ? '' : 'log';
    renderScheduleTools();
  });
  var restore = $('#ce-restore');
  if (restore) restore.addEventListener('click', function () {
    if (!confirm('确定恢复原始课表吗？这台手机上的课程增删改和异动记录会全部清掉。')) return;
    var pack = classCourseEdits(true);
    delete pack.all.byClass[currentClassId || '_none'];
    saveCourseEdits(pack.all);
    scheduleToolsOpen = '';
    afterCourseEdit();
  });
  $$('#schedule-tools [data-ce-edit]').forEach(function (b) {
    b.addEventListener('click', function () {
      var found = null;
      effectiveCourses().forEach(function (c) { if (c.id === b.getAttribute('data-ce-edit')) found = c; });
      if (found) courseEditModal(found);
    });
  });
}

/* ----- 四六级倒计时 + 便签 ----- */
var CET_EXAM_DATES = ['2026-12-12', '2027-06-12', '2027-12-11'];
function nextCetExam(today) {
  var now = today || new Date();
  var todayKey = dateKey(now);
  for (var i = 0; i < CET_EXAM_DATES.length; i++) {
    if (CET_EXAM_DATES[i] >= todayKey) {
      var d = parseDateKey(CET_EXAM_DATES[i]);
      var days = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) -
        new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
      return { date: d, key: CET_EXAM_DATES[i], days: days };
    }
  }
  return null;
}
function loadNotes() {
  try {
    var raw = localStorage.getItem(LS_NOTES_KEY);
    var arr = raw ? JSON.parse(raw) : [];
    if (Array.isArray(arr)) return arr.filter(function (n) { return n && n.id && n.text; });
  } catch (e) { /* 损坏则重置 */ }
  return [];
}
function saveNotes(notes) {
  try { localStorage.setItem(LS_NOTES_KEY, JSON.stringify(notes)); } catch (e) { alert('本地存储已满，保存失败'); }
}
function noteDaysLeft(note, today) {
  if (!note.due) return null;
  var due = parseDateKey(note.due);
  if (!due) return null;
  var now = today || new Date();
  return Math.round((due - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
}
function dueNotes(today) {
  return loadNotes().filter(function (n) {
    var d = noteDaysLeft(n, today);
    return d !== null && d <= 3;
  }).sort(function (a, b) { return noteDaysLeft(a, today) - noteDaysLeft(b, today); });
}
function renderStudyExtras() {
  var box = $('#study-extras');
  if (!box) return;
  var cet = nextCetExam();
  var notes = loadNotes().slice().sort(function (a, b) {
    return String(a.due || '9999').localeCompare(String(b.due || '9999'));
  });
  var cetHtml = cet
    ? '<div class="card"><h2>四六级倒计时</h2>' +
      '<p class="muted">下一场考试 ' + cet.key + '（' + fmtDate(cet.date) + '）</p>' +
      '<p><span class="big">' + cet.days + '</span> 天' + (cet.days === 0 ? ' · 就是今天，加油' : '') + '</p></div>'
    : '<div class="card"><h2>四六级倒计时</h2><p class="muted">已内置的考试日期都过去了，等新一轮报名通知。</p></div>';
  var notesHtml = '<div class="card"><h2>便签</h2>' +
    (notes.length ? notes.map(function (n) {
      var d = noteDaysLeft(n);
      var pill = d === null ? '' : d < 0 ? '<span class="pill overdue">已到期 ' + (-d) + ' 天</span>'
        : d === 0 ? '<span class="pill overdue">今天到期</span>'
        : d <= 3 ? '<span class="pill overdue">还剩 ' + d + ' 天</span>'
        : '<span class="pill">还剩 ' + d + ' 天</span>';
      return '<div class="item"><div class="item-top"><div class="item-title">' + esc(n.text) + '</div>' + pill + '</div>' +
        '<div class="item-sub">' + (n.due ? '到期 ' + esc(n.due) : '无到期日期') + '</div>' +
        '<div class="item-actions"><button class="btn btn-danger" data-note-del="' + esc(n.id) + '" type="button">删除</button></div></div>';
    }).join('') : '<div class="empty">还没有便签，记一件别忘了的事吧。</div>') +
    '<form id="note-form"><label>便签内容<input id="note-text" type="text" placeholder="例如：交实训报告背面照片"></label>' +
    '<label>到期日期（可选）<input id="note-due" type="date"></label>' +
    '<button class="btn btn-primary" type="submit">＋ 记下来</button></form>' +
    '<p class="hint">到期或 3 天内到期的便签，会在今日页顶部提醒。</p></div>';
  box.innerHTML = cetHtml + notesHtml;
  $('#note-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var text = ($('#note-text').value || '').trim();
    if (!text) { alert('先填便签内容'); return; }
    var list = loadNotes();
    list.push({ id: uid(), text: text, due: $('#note-due').value || '', createdAt: new Date().toISOString() });
    saveNotes(list);
    renderStudyExtras();
    renderToday();
  });
  $$('#study-extras [data-note-del]').forEach(function (b) {
    b.addEventListener('click', function () {
      saveNotes(loadNotes().filter(function (n) { return n.id !== b.getAttribute('data-note-del'); }));
      renderStudyExtras();
      renderToday();
    });
  });
}

/* ----- 电费余额历史与趋势 ----- */
function loadPowerHistory() {
  try {
    var raw = localStorage.getItem(LS_POWER_HISTORY_KEY);
    var arr = raw ? JSON.parse(raw) : [];
    if (Array.isArray(arr)) {
      return arr.filter(function (r) { return r && r.date && isFinite(+r.balance); })
        .sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
    }
  } catch (e) { /* 损坏则重置 */ }
  return [];
}
function recordPowerHistory(balance) {
  var list = loadPowerHistory();
  list.push({ date: new Date().toISOString(), balance: +balance });
  list = list.slice(-60);
  try { localStorage.setItem(LS_POWER_HISTORY_KEY, JSON.stringify(list)); } catch (e) { /* 忽略 */ }
}
function powerTrendHtml() {
  var list = loadPowerHistory();
  if (list.length < 2) {
    return '<section class="power-history"><div class="section-title"><strong>余额趋势</strong><span>记录两次以上出曲线</span></div>' +
      '<p class="hint">每次更新余额都会记一笔，攒够两次这里就画趋势线。</p></section>';
  }
  var w = 320, h = 110, padX = 26, padTop = 14, padBottom = 22;
  var values = list.map(function (r) { return +r.balance; });
  var min = Math.min.apply(null, values.concat([0]));
  var max = Math.max.apply(null, values);
  if (max === min) max = min + 1;
  var x = function (i) { return padX + i * (w - padX * 2) / (list.length - 1); };
  var y = function (v) { return padTop + (max - v) * (h - padTop - padBottom) / (max - min); };
  var points = list.map(function (r, i) { return x(i).toFixed(1) + ',' + y(+r.balance).toFixed(1); }).join(' ');
  var dots = list.map(function (r, i) {
    return '<circle cx="' + x(i).toFixed(1) + '" cy="' + y(+r.balance).toFixed(1) + '" r="3" fill="var(--accent)"/>';
  }).join('');
  var first = list[0], last = list[list.length - 1];
  var fmt = function (iso) { var d = new Date(iso); return isNaN(d.getTime()) ? '' : fmtDate(d); };
  return '<section class="power-history"><div class="section-title"><strong>余额趋势</strong><span>最近 ' + list.length + ' 次记录</span></div>' +
    '<svg viewBox="0 0 ' + w + ' ' + h + '" width="100%" role="img" aria-label="电费余额趋势折线图">' +
    '<line x1="' + padX + '" y1="' + y(20).toFixed(1) + '" x2="' + (w - padX) + '" y2="' + y(20).toFixed(1) + '" stroke="var(--danger)" stroke-dasharray="4 4" stroke-width="1"/>' +
    '<text x="' + (w - padX) + '" y="' + (y(20) - 4).toFixed(1) + '" text-anchor="end" font-size="9" fill="var(--danger)">20</text>' +
    '<polyline points="' + points + '" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>' + dots +
    '<text x="' + padX + '" y="' + (h - 6) + '" font-size="9" fill="var(--muted)">' + esc(fmt(first.date)) + ' · ' + first.balance + '</text>' +
    '<text x="' + (w - padX) + '" y="' + (h - 6) + '" text-anchor="end" font-size="9" fill="var(--muted)">' + esc(fmt(last.date)) + ' · ' + last.balance + '</text>' +
    '</svg></section>';
}
function powerLowBalance() {
  return DB && DB.power && DB.power.balance != null && +DB.power.balance < 20;
}
function todayAlertsHtml() {
  var html = '';
  dueNotes().forEach(function (n) {
    var d = noteDaysLeft(n);
    html += '<div class="warn">📌 便签「' + esc(n.text) + '」' +
      (d < 0 ? '已到期 ' + (-d) + ' 天' : d === 0 ? '今天到期' : '还剩 ' + d + ' 天到期') + '</div>';
  });
  if (powerLowBalance()) {
    html += '<div class="warn">⚠️ 电费余额只剩 ' + DB.power.balance + ' 度（低于 20），记得去金雀充点电。</div>';
  }
  return html;
}

/* ----- 主题与面板排序 ----- */
function themeSetting() {
  try {
    var v = localStorage.getItem(LS_THEME_KEY);
    if (v === 'dark' || v === 'light' || v === 'system') return v;
  } catch (e) { /* 忽略 */ }
  return 'light';
}
function applyTheme() {
  var setting = themeSetting();
  var dark = setting === 'dark' ||
    (setting === 'system' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#111113' : '#f5f5f7');
}
function setTheme(setting) {
  try { localStorage.setItem(LS_THEME_KEY, setting); } catch (e) { /* 忽略 */ }
  applyTheme();
}
var PANEL_HUBS = {
  study: { view: 'view-study', label: '学习', items: [['schedule', '课表'], ['homework', '作业'], ['grades', '成绩'], ['chaoxing', '学习通']] },
  life: { view: 'view-life', label: '生活', items: [['laundry', '洗衣'], ['qzxy', '趣智设备'], ['parcels', '快递'], ['electricity', '电费']] }
};
function loadPanelOrder() {
  try {
    var raw = localStorage.getItem(LS_PANEL_ORDER_KEY);
    var data = raw ? JSON.parse(raw) : null;
    if (data && typeof data === 'object') return data;
  } catch (e) { /* 损坏则重置 */ }
  return {};
}
function panelOrderFor(hub) {
  var defaults = PANEL_HUBS[hub].items.map(function (it) { return it[0]; });
  var saved = loadPanelOrder()[hub];
  if (!Array.isArray(saved)) return defaults;
  var out = saved.filter(function (id) { return defaults.indexOf(id) !== -1; });
  defaults.forEach(function (id) { if (out.indexOf(id) === -1) out.push(id); });
  return out;
}
function applyPanelOrder() {
  Object.keys(PANEL_HUBS).forEach(function (hub) {
    var grid = document.querySelector('#' + PANEL_HUBS[hub].view + ' .hub-grid');
    if (!grid) return;
    var order = panelOrderFor(hub);
    order.forEach(function (id) {
      var card = grid.querySelector('[data-panel="' + id + '"]');
      if (card) grid.appendChild(card);
    });
  });
}
function movePanel(hub, id, dir) {
  var order = panelOrderFor(hub);
  var i = order.indexOf(id);
  var j = i + dir;
  if (i < 0 || j < 0 || j >= order.length) return;
  order.splice(i, 1);
  order.splice(j, 0, id);
  var all = loadPanelOrder();
  all[hub] = order;
  try { localStorage.setItem(LS_PANEL_ORDER_KEY, JSON.stringify(all)); } catch (e) { /* 忽略 */ }
  applyPanelOrder();
  renderSettings();
}
function renderSettings() {
  var box = $('#settings-body');
  if (!box) return;
  var theme = themeSetting();
  var startKey = semesterStartKey() || DEFAULT_WEEK1_KEY;
  var panelHtml = Object.keys(PANEL_HUBS).map(function (hub) {
    var labels = {};
    PANEL_HUBS[hub].items.forEach(function (it) { labels[it[0]] = it[1]; });
    var rows = panelOrderFor(hub).map(function (id, i, arr) {
      return '<div class="log-row"><span><b>' + esc(labels[id]) + '</b></span><span class="btn-row">' +
        '<button class="btn btn-small" data-panel-move="' + hub + ':' + id + ':-1" type="button"' + (i === 0 ? ' disabled' : '') + '>上移</button>' +
        '<button class="btn btn-small" data-panel-move="' + hub + ':' + id + ':1" type="button"' + (i === arr.length - 1 ? ' disabled' : '') + '>下移</button>' +
        '</span></div>';
    }).join('');
    return '<p class="muted">' + PANEL_HUBS[hub].label + '面板顺序</p><div class="history-list">' + rows + '</div>';
  }).join('');
  box.innerHTML =
    '<label>外观主题<select id="settings-theme">' +
    '<option value="light"' + (theme === 'light' ? ' selected' : '') + '>浅色（默认）</option>' +
    '<option value="dark"' + (theme === 'dark' ? ' selected' : '') + '>深色</option>' +
    '<option value="system"' + (theme === 'system' ? ' selected' : '') + '>跟随系统</option></select></label>' +
    '<label>学期第 1 周周一<input id="settings-semester-start" type="date" value="' + esc(startKey) + '"></label>' +
    '<div class="btn-row"><button class="btn btn-primary" id="settings-semester-save" type="button">保存学期开始日</button>' +
    '<button class="btn" id="settings-semester-reset" type="button">恢复默认（2026-08-31）</button></div>' +
    '<p class="hint">改完周次立刻按新日期换算。节假日「休/班」标记按国务院 2026 年安排内置；2027 年安排尚未公布，暂只标到 2026 年底。</p>' +
    panelHtml;
  $('#settings-theme').addEventListener('change', function () { setTheme(this.value); });
  $('#settings-semester-save').addEventListener('click', function () {
    var v = $('#settings-semester-start').value;
    if (!v || !parseDateKey(v)) { alert('先选第 1 周周一的日期'); return; }
    setSemesterStart(v);
    renderSettings();
  });
  $('#settings-semester-reset').addEventListener('click', function () {
    setSemesterStart('');
    renderSettings();
  });
  $$('#settings-body [data-panel-move]').forEach(function (b) {
    b.addEventListener('click', function () {
      var p = b.getAttribute('data-panel-move').split(':');
      movePanel(p[0], p[1], +p[2]);
    });
  });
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
/* ---------- 新用户引导：学院 → 专业 → 班级 ---------- */
var onboardingState = { step: 1, college: '', major: '', classId: '' };

function onboardingClassMeta(cls) {
  var meta = (cls && cls.data && cls.data.meta) || {};
  var name = cls.name || meta.className || cls.id;
  var parsedNo = String(name).match(/(\d+)\s*班\s*$/);
  return {
    id: cls.id,
    name: name,
    classNo: +cls.classNo || (parsedNo ? +parsedNo[1] : 0),
    college: cls.college || meta.college || '其他学院',
    major: cls.major || meta.major || '其他专业',
    grade: cls.grade || meta.grade || ''
  };
}
function onboardingEntries() {
  var out = [];
  CLASSES.forEach(function (c) { out.push(onboardingClassMeta(c)); });
  LOCAL_CLASSES.forEach(function (c) { out.push(onboardingClassMeta(c)); });
  return out.filter(function (c) { return c.id && c.name; });
}
function uniqueOnboardingValues(list) {
  var seen = {}, out = [];
  list.forEach(function (v) {
    v = String(v || '').trim();
    if (v && !seen[v]) { seen[v] = true; out.push(v); }
  });
  return out;
}
function onboardingColleges() {
  var fromCatalog = (ONBOARDING_CATALOG.colleges || []).map(function (c) { return c.name; });
  return uniqueOnboardingValues(fromCatalog.concat(onboardingEntries().map(function (c) { return c.college; })));
}
function onboardingMajorsFor(college) {
  var catalogCollege = (ONBOARDING_CATALOG.colleges || []).filter(function (c) { return c.name === college; })[0];
  var catalogMajors = catalogCollege && Array.isArray(catalogCollege.majors) ? catalogCollege.majors : [];
  return uniqueOnboardingValues(catalogMajors.concat(onboardingEntries().filter(function (c) {
    return c.college === college;
  }).map(function (c) { return c.major; })));
}
function onboardingClassesFor(college, major) {
  var actual = onboardingEntries().filter(function (c) {
    return c.college === college && c.major === major;
  });
  var count = Math.max(1, +ONBOARDING_CATALOG.classCount || 20);
  var grade = ONBOARDING_CATALOG.grade || '2026级';
  var used = {};
  var out = [];
  for (var n = 1; n <= count; n++) {
    var found = null;
    actual.forEach(function (c) {
      if (!found && (+c.classNo === n || new RegExp(String(n) + '\\s*班$').test(String(c.name)))) found = c;
    });
    if (found) used[found.id] = true;
    out.push({
      id: found ? found.id : ('catalog:' + college + '|' + major + '|' + n),
      name: found ? found.name : (grade + major + n + '班'),
      classNo: n,
      college: college,
      major: major,
      grade: grade,
      available: !!found
    });
  }
  actual.forEach(function (c) {
    if (!used[c.id]) out.push({ id: c.id, name: c.name, classNo: c.classNo || 0, college: c.college, major: c.major, grade: c.grade, available: true });
  });
  return out;
}
function readOnboardingRecord() {
  try {
    var raw = localStorage.getItem(LS_ONBOARDING_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) { return null; }
}
function saveOnboardingRecord(record) {
  try { localStorage.setItem(LS_ONBOARDING_KEY, JSON.stringify(record)); } catch (e) { /* 忽略 */ }
}
function onboardingSelection() {
  if (onboardingState.step === 1) return onboardingState.college;
  if (onboardingState.step === 2) return onboardingState.major;
  return onboardingState.classId;
}
function setOnboardingStep(step) {
  onboardingState.step = Math.max(1, Math.min(3, step));
  if (step < 3) onboardingState.classId = '';
  if (step < 2) onboardingState.major = '';
  renderOnboarding();
}
function onboardingChosenClass() {
  var found = null;
  onboardingClassesFor(onboardingState.college, onboardingState.major).forEach(function (c) {
    if (c.id === onboardingState.classId) found = c;
  });
  return found;
}
function onboardingAvailableCount(college, major) {
  return onboardingEntries().filter(function (c) {
    return c.college === college && (!major || c.major === major);
  }).length;
}
function renderOnboarding() {
  var overlay = $('#onboarding');
  if (!overlay || overlay.hidden) return;
  var step = onboardingState.step;
  $('#onboarding-progress').textContent = '第 ' + step + ' / 3 步';
  $('#onboarding-desc').textContent = step === 1
    ? '先选你的学院，后面只会显示对应专业。标「已有课表」的选完直接能用。'
    : step === 2
      ? (onboardingState.college + ' · 选择专业')
      : (onboardingState.college + ' · ' + onboardingState.major + ' · 选择班级');
  var options = $('#onboarding-options');
  var html = '';
  if (step === 1) {
    var colleges = onboardingColleges().map(function (college) {
      var count = 0;
      onboardingMajorsFor(college).forEach(function (major) {
        count += onboardingClassesFor(college, major).length;
      });
      return { name: college, count: count, ready: onboardingAvailableCount(college) };
    }).filter(function (c) { return c.count > 0; });
    colleges.sort(function (a, b) { return b.ready - a.ready; });
    colleges.forEach(function (c) {
      html += '<button class="onboarding-option' + (onboardingState.college === c.name ? ' selected' : '') +
        '" type="button" data-onb-college="' + esc(c.name) + '"><strong>' + esc(c.name) +
        (c.ready ? ' <span class="onb-ready">已有课表</span>' : '') +
        '</strong><small>' + c.count + ' 个可选班级</small></button>';
    });
  } else if (step === 2) {
    var majors = onboardingMajorsFor(onboardingState.college).map(function (major) {
      return { name: major, count: onboardingClassesFor(onboardingState.college, major).length,
        ready: onboardingAvailableCount(onboardingState.college, major) };
    });
    majors.sort(function (a, b) { return b.ready - a.ready; });
    majors.forEach(function (m) {
      html += '<button class="onboarding-option' + (onboardingState.major === m.name ? ' selected' : '') +
        '" type="button" data-onb-major="' + esc(m.name) + '"><strong>' + esc(m.name) +
        (m.ready ? ' <span class="onb-ready">已有课表</span>' : '') +
        '</strong><small>' + m.count + ' 个班级</small></button>';
    });
  } else {
    var classes = onboardingClassesFor(onboardingState.college, onboardingState.major).slice();
    classes.sort(function (a, b) { return (b.available ? 1 : 0) - (a.available ? 1 : 0); });
    classes.forEach(function (cls) {
      html += '<button class="onboarding-option' + (onboardingState.classId === cls.id ? ' selected' : '') +
        '" type="button" data-onb-class="' + esc(cls.id) + '"><strong>' + esc(cls.name) +
        (cls.available ? ' <span class="onb-ready">已有课表</span>' : '') +
        '</strong><small>' + esc(cls.grade || '') + (cls.available ? ' · 选完直接看课表' : ' · 选完导入自己课表') + '</small></button>';
    });
  }
  options.innerHTML = html || '<div class="empty">暂时没有匹配的班级，可以先跳过，稍后手动导入课表。</div>';
  var search = $('#onboarding-search');
  if (search) {
    search.value = '';
    search.placeholder = step === 1 ? '搜学院，如：经济管理' : step === 2 ? '搜专业，如：电子商务' : '搜班级，如：2班';
  }
  $('#onboarding-back').disabled = step === 1;
  var next = $('#onboarding-next');
  next.textContent = step === 3 ? '进入漯食通' : '下一步';
  next.disabled = !onboardingSelection();
}
function showOnboarding() {
  var overlay = $('#onboarding');
  if (!overlay) return;
  overlay.hidden = false;
  renderOnboarding();
}
function dismissOnboarding(skipped) {
  var chosen = onboardingChosenClass();
  saveOnboardingRecord({
    completed: true,
    skipped: !!skipped,
    college: skipped ? '' : onboardingState.college,
    major: skipped ? '' : onboardingState.major,
    classId: skipped ? '' : onboardingState.classId,
    updatedAt: new Date().toISOString()
  });
  var overlay = $('#onboarding');
  if (overlay) overlay.hidden = true;
  if (skipped || !chosen) {
    renderToday();
    return;
  }
  if (!chosen.available || !findClass(chosen.id)) {
    var input = $('#import-class-name');
    if (input) input.value = chosen.name;
    var pending = $('#import-pending');
    if (pending) {
      pending.hidden = false;
      pending.textContent = '已选择「' + chosen.name + '」，这个班还没有现成课表。用下面的图片 / Excel 导入或手动录入，保存后就能在今日和课表页看到。';
    }
    switchView('import');
    return;
  }
  loadClass(chosen.id).then(function () {
    switchView('schedule');
  }).catch(function () {
    renderAll();
    alert('班级课表加载失败，可以稍后从顶部班级下拉重新选择。');
  });
}
function onboardingNext() {
  if (!onboardingSelection()) return;
  if (onboardingState.step < 3) {
    setOnboardingStep(onboardingState.step + 1);
    return;
  }
  dismissOnboarding(false);
}
function onboardingExistingUser(savedClassId) {
  var prior = readOnboardingRecord();
  if (prior && prior.completed) return;
  var cls = onboardingEntries().filter(function (c) { return c.id === savedClassId; })[0];
  saveOnboardingRecord({
    completed: true,
    skipped: false,
    college: cls ? cls.college : '',
    major: cls ? cls.major : '',
    classId: savedClassId,
    existingUser: true,
    updatedAt: new Date().toISOString()
  });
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
    // v2.7.0 周次修正迁移：旧导入班级存的 2026-09-07 按新锚点 2026-08-31 算
    if (String(TT.meta.week1Start) === '2026-09-07') TT.meta.week1Start = '2026-08-31';
    var p = String(TT.meta.week1Start).split('-');
    if (p.length === 3) WEEK1 = new Date(+p[0], +p[1] - 1, +p[2]);
  }
  applySemesterStart(); // 用户自定义学期开始日优先于课表 meta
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
    '<div class="btn-row"><button class="btn" id="course-modal-edit" type="button">编辑 / 删除</button>' +
    '<button class="btn btn-primary" onclick="closeModal()" type="button">知道了</button></div>'
  );
  $('#course-modal-edit').addEventListener('click', function () { courseEditModal(c); });
}

/* ---------- 今日 ---------- */
function renderToday() {
  var el = $('#today-body');
  var now = new Date();
  var weekday = '日一二三四五六'[now.getDay()];
  var pending0 = DB.homework.filter(function (h) { return !h.done; }).length;
  var badge0 = $('#badge-hw');
  if (pending0 > 0) { badge0.hidden = false; badge0.textContent = pending0; }
  else { badge0.hidden = true; }
  if (!TT) {
    if (classLoadFailed) {
      el.innerHTML = '<div class="card"><p class="muted">课表数据加载失败：请用本地服务器打开（python3 -m http.server），不要直接双击文件。</p></div>';
      return;
    }
    el.innerHTML = todayAlertsHtml() +
      '<section class="today-intro page-enter">' +
      '<div class="eyebrow">星期' + weekday + ' · ' + fmtDate(now) + holidayPillHtml(now) + '</div>' +
      '<h1>' + greetingText(now) + '</h1>' +
      '<p>先选择你的班级，接下来的课表和提醒会出现在这里。</p>' +
      '</section>' +
      '<section class="card welcome-card page-enter">' +
      '<div class="welcome-title">欢迎来到漯食通</div>' +
      '<p class="muted">课表按班级来，先选你的班；作业、成绩、取件码这些只记在你自己手机上。</p>' +
      '<div class="class-pick-list">' + classPickButtonsHtml() +
      '<button class="btn btn-primary" type="button" data-goto-import>导入我的课表</button></div>' +
      '</section>' +
      '<section class="card soft-note page-enter"><p class="muted">还没你的班？去「导入」页用图片、手动或 Excel 三种方式加课表。</p></section>';
    bindClassPickButtons(el);
    return;
  }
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
  var next = null, current = null;
  todayCourses.forEach(function (it) {
    var s = toMin(it.p.start), e = toMin(it.p.end);
    if (nowMin >= s && nowMin < e) current = it;
    else if (nowMin < s && !next) next = it;
  });
  var heroNextLabel = '今日安排';
  var heroNextName = todayCourses.length ? '今天的课都上完啦' : '今天没有课';
  var heroNextMeta = todayCourses.length ? '可以慢下来，休息一下' : '留一点时间给自己';
  if (current) {
    heroNextLabel = '正在上课';
    heroNextName = current.c.name;
    heroNextMeta = '还剩 ' + (toMin(current.p.end) - nowMin) + ' 分钟下课';
  } else if (next) {
    heroNextLabel = '下一节';
    heroNextName = next.c.name;
    heroNextMeta = next.p.start + ' 开始 · ' + (toMin(next.p.start) - nowMin) + ' 分钟后';
  }
  var pending = DB.homework.filter(function (h) { return !h.done; }).length;
  var dayOffsets = [-1, 0, 1, 2, 3, 4, 5, 6];
  function dayCourses(offset) {
    var d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    var dWeekday = d.getDay() === 0 ? 7 : d.getDay();
    var dWeek = weekOf(d);
    var list = [];
    TT.periods.forEach(function (p) {
      coursesAt(dWeekday, p.slot).forEach(function (c) {
        if (isActive(c, dWeek)) list.push({ c: c, p: p });
      });
    });
    list.sort(function (a, b) { return a.p.slot - b.p.slot; });
    return { date: d, list: list };
  }
  function dayRows(items, offset, date) {
    if (!items.length) return '<div class="empty">' + (offset < 0 ? '这一天没有课' : '这一天没有课，好好休息。') + '</div>';
    return items.map(function (it) {
      var s = toMin(it.p.start), e = toMin(it.p.end);
      var cls = '';
      if (offset === 0) cls = nowMin >= e ? ' done' : (nowMin >= s && nowMin < e ? ' now' : '');
      return '<div class="class-row' + cls + '">' +
        '<div class="time">' + it.p.start + '<small>' + it.p.end + '</small></div>' +
        '<div class="info"><div>' + esc(it.c.name) + '</div>' +
        '<div class="room">' + esc(it.c.teacher || '') + (it.c.teacher ? ' · ' : '') + esc(it.c.roomShort || it.c.room || '') + '</div></div>' +
        '<div class="room">第' + it.p.periods[0] + '–' + it.p.periods[1] + '节</div></div>';
    }).join('');
  }
  function dayTitle(offset, date) {
    if (offset === -1) return '昨天';
    if (offset === 0) return '今天';
    if (offset === 1) return '明天';
    return '周' + '日一二三四五六'[date.getDay()];
  }
  function dayOverview(offset, day) {
    var label, nextLabel, nextName, nextMeta;
    if (offset === 0) {
      label = '今日概览';
      nextLabel = heroNextLabel;
      nextName = heroNextName;
      nextMeta = heroNextMeta;
    } else {
      label = offset === -1 ? '昨日概览' : (offset === 1 ? '明日概览' : '周' + '日一二三四五六'[day.date.getDay()] + '概览');
      if (day.list.length) {
        var first = day.list[0];
        nextLabel = '第一节课';
        nextName = first.c.name;
        nextMeta = first.p.start + ' · ' + esc(first.c.roomShort || first.c.room || '') + (first.c.teacher ? ' · ' + esc(first.c.teacher) : '');
      } else {
        nextLabel = '当天安排';
        nextName = '这一天没有课';
        nextMeta = offset < 0 ? '已经过去啦' : '可以提前安排其他事';
      }
    }
    return '<section class="today-overview">' +
      '<div class="overview-top"><span>' + label + '</span><span>第 ' + weekOf(day.date) + ' 周</span></div>' +
      '<div class="overview-number"><strong>' + day.list.length + '</strong><span>节课</span></div>' +
      '<div class="overview-line"></div>' +
      '<div class="overview-next"><div><small>' + nextLabel + '</small><strong>' + esc(nextName) + '</strong></div>' +
      '<span>' + nextMeta + '</span></div>' +
      '</section>';
  }
  var pagesHtml = dayOffsets.map(function (offset) {
    var day = dayCourses(offset);
    var title = dayTitle(offset, day.date);
    return '<section class="day-page' + (offset === 0 ? ' today' : '') + '">' +
      dayOverview(offset, day) +
      '<div class="day-head"><div class="day-title">' + title + '</div>' +
      '<div class="day-sub">' + fmtDate(day.date) + holidayPillHtml(day.date) + ' · 第 ' + weekOf(day.date) + ' 周</div></div>' +
      '<div class="course-timeline">' + dayRows(day.list, offset, day.date) + '</div>' +
      '</section>';
  }).join('');

  el.innerHTML = todayAlertsHtml() +
    '<section class="today-intro page-enter">' +
    '<div class="eyebrow">星期' + weekday + ' · ' + fmtDate(now) + holidayPillHtml(now) + '</div>' +
    '<h1>' + greetingText(now) + '</h1>' +
    '<p>' + (todayCourses.length ? '今天有 ' + todayCourses.length + ' 节课，下一段安排已经整理好。' : '今天没有课，把时间留给更重要的事。') + '</p>' +
    '</section>' +
    '<div class="section-title"><strong>课程安排</strong><span>左右滑动切换日期</span></div>' +
    '<div class="day-carousel page-enter">' + pagesHtml + '</div>' +
    (pending ? '<button class="card homework-notice page-enter" type="button" data-today-homework>' +
      '<span><b>' + pending + ' 项作业待提交</b><small>去「作业」页查看截止时间</small></span><i>›</i></button>' : '');
  var homeworkBtn = el.querySelector('[data-today-homework]');
  if (homeworkBtn) homeworkBtn.addEventListener('click', function () { switchView('homework'); });
  var carousel = el.querySelector('.day-carousel');
  var todayPage = el.querySelector('.day-page.today');
  if (carousel && todayPage) {
    var center = todayPage.offsetLeft - (carousel.clientWidth - todayPage.offsetWidth) / 2;
    carousel.scrollLeft = Math.max(0, center);
  }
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
        '<button class="btn btn-primary" type="button" data-goto-import>导入我的课表</button></div></div>';
      bindClassPickButtons(grid);
    }
    renderScheduleTools();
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
      '周' + '一二三四五六日'[i] + '<small>' + fmtDate(d) + holidayPillHtml(d) + '</small></div>';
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
      effectiveCourses().forEach(function (x) { if (x.id === el.getAttribute('data-course')) c = x; });
      if (c) courseModal(c, viewWeek);
    });
  });
  renderScheduleTools();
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
  var html = '<h2>快递取件码</h2>' +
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
var POWER_PLATFORM_URL = 'https://www.jinquedq.com/node/web/wechat/personal/deviceElecWeb';

function isWechatBrowser() {
  return /MicroMessenger/i.test((navigator && navigator.userAgent) || '');
}

function formatPowerUpdatedAt(value) {
  if (!value) return '';
  var date = new Date(value);
  if (isNaN(date.getTime())) return '';
  try {
    return date.toLocaleString('zh-CN', {
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hour12: false
    });
  } catch (e) {
    return date.toISOString().slice(0, 16).replace('T', ' ');
  }
}

function copyPowerPlatformLink() {
  var box = $('#power-platform-url');
  if (!box) return;
  var done = function () {
    var btn = $('#power-platform-copy');
    if (btn) btn.textContent = '已复制链接';
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(POWER_PLATFORM_URL).then(done).catch(function () {
      box.focus();
      if (box.select) box.select();
      if (document.execCommand) document.execCommand('copy');
      done();
    });
  } else {
    box.focus();
    if (box.select) box.select();
    if (document.execCommand) document.execCommand('copy');
    done();
  }
}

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
  var inWechat = isWechatBrowser();
  var updated = formatPowerUpdatedAt(pw.balanceUpdatedAt);
  var platformAction = (inWechat
    ? '<a class="btn btn-primary" id="power-platform-open" href="' + POWER_PLATFORM_URL + '" target="_blank" rel="noopener">打开官方平台</a>'
    : '') +
    '<button class="btn' + (inWechat ? '' : ' btn-primary') + '" id="power-platform-copy" type="button">' +
    (inWechat ? '复制官方链接' : '复制链接到微信打开') + '</button>';
  var balanceValue = pw.balance == null ? '未设置' : pw.balance;
  var meterPct = pw.balance == null ? 0 : Math.max(2, Math.min(100, pw.balance));
  card.innerHTML =
    '<div class="power-heading">' +
    '<div><div class="eyebrow">电费账户</div><h2>剩余电量</h2></div>' +
    '<span class="manual-pill">' + (updated ? '手动更新' : '尚未记录') + '</span>' +
    '</div>' +
    '<div class="power-number' + (pw.balance == null ? ' empty' : '') + '"><strong>' + balanceValue + '</strong>' + (pw.balance == null ? '' : '<span>度</span>') + '</div>' +
    '<p class="power-updated">' + (updated ? '余额上次手动更新：' + esc(updated) : '余额尚未手动更新') + '</p>' +
    '<div class="power-meter"><i style="width:' + meterPct + '%"></i></div>' +
    '<div class="power-meter-note"><span>低余额提醒线 ' + pw.threshold + ' 度</span><span>' + (pw.balance == null ? '等待记录' : '仅供本人查看') + '</span></div>' +
    warn +
    '<section class="power-mode platform-card">' +
    '<div class="platform-top"><span>官方数据源</span><span>微信</span></div>' +
    '<div class="power-mode-head"><span class="pill">方案 3 · 临时</span><strong>官方入口 + 手动记录</strong></div>' +
    '<p class="muted">平台登录只在微信内有效，漯食通暂不读取平台账号，也不会把手动余额冒充成实时数据。</p>' +
    '<input class="power-platform-url" id="power-platform-url" type="text" readonly aria-label="智能充电物联平台官方链接" value="' + POWER_PLATFORM_URL + '">' +
    '<div class="btn-row">' + platformAction + '</div>' +
    '<p class="hint">' + (inWechat
      ? '已检测到微信浏览器：点“打开官方平台”，进入账号管理查看电表；查到后回这里手填余额。'
      : '当前不在微信内：先复制链接，再打开微信粘贴访问；普通浏览器登录不了这个电表页。') + '</p>' +
    '</section>' +
    '<div class="power-update">' +
    '<label>更新当前余额<input id="power-balance" type="number" min="0" step="1" value="' + (pw.balance == null ? '' : pw.balance) + '" placeholder="输入余额（度）"></label>' +
    '<button class="btn btn-primary" id="power-balance-save">保存</button>' +
    '</div>' +
    '<div class="power-settings"><span>低余额提醒线</span>' +
    '<input id="power-threshold" type="number" min="0" step="5" value="' + pw.threshold + '">' +
    '<span>度</span><button class="btn btn-small" id="power-threshold-save">保存</button></div>' +
    powerTrendHtml() +
    '<section class="power-history">' +
    '<div class="section-title"><strong>购电记录</strong><span>累计 ' + total + ' 度' + (months ? ' · ' + esc(months) : '') + '</span></div>' +
    '<div class="history-list">' + pw.log.slice().sort(function (a, b) { return b.date.localeCompare(a.date); }).map(function (r) {
      return '<div class="log-row"><span><b>' + esc(r.note || '购电') + ' ' + r.kwh + ' 度</b><small>' + esc(r.date) + '</small></span>' +
        '<button class="btn btn-small" data-power-del="' + r.id + '">删除</button></div>';
    }).join('') + '</div>' +
    '<form id="power-form" class="form-inline power-add-form">' +
    '<input id="power-date" type="date" required>' +
    '<input id="power-kwh" type="number" min="1" step="1" placeholder="度数，如 60" required>' +
    '<button class="btn btn-primary" type="submit">＋ 记一笔购电</button></form>' +
    '</section>';
  $('#power-platform-copy').addEventListener('click', copyPowerPlatformLink);
  $('#power-balance-save').addEventListener('click', function () {
    var v = parseFloat($('#power-balance').value);
    if (isNaN(v) || v < 0) { alert('请输入正确的余额度数'); return; }
    pw.balance = v;
    pw.balanceUpdatedAt = new Date().toISOString();
    recordPowerHistory(v);
    saveDB(); renderPower(); renderToday();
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
var laundryPointsPromise = null; // 点位列表请求进行中时复用，避免重复发 nearPosition
var laundryPointsAttempted = false; // 自动进页只拉一次，失败不自动重试（手动刷新可重试）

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
  if (laundryPointsPromise) return laundryPointsPromise;
  laundryPointsAttempted = true;
  laundryPointsPromise = haierFetch('position/nearPosition', { lng: 113.98402, lat: 33.63332, page: 1, pageSize: 100 })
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
    })
    .then(function (res) { laundryPointsPromise = null; return res; });
  return laundryPointsPromise;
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
    html += '<div class="card"><p class="muted">这里还有：' + esc(other.join('、')) + '（也在同一接口里返回，状态同上）</p></div>';
  }
  box.innerHTML = html;
}
function scrollLaundryResult() {
  var box = $('#laundry-result');
  if (!box || !box.scrollIntoView) return;
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  box.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
}
function setLaundryBusy(busy) {
  var pairs = [['#laundry-refresh', '查一下'], ['#laundry-point-go', '查这个点位']];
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
  if (laundryPointsAttempted && !laundryPointsPromise) {
    // 上次自动拉取已失败：不重复发请求，等用户手动点「刷新点位列表」
    status.className = 'status-line err';
    status.textContent = '点位列表还没拉到，点「刷新点位列表」重试，或在下面手动填点位 id。';
    if (fallback) fallback.hidden = false;
    renderLaundryPoints();
    if (laundryPointId) { refreshLaundryDevices(true); startLaundryTimer(); }
    return;
  }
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

/* ---------- 趣智校园：热水器 / 饮水机 / 联网吹风机 ---------- */
var QZXY_BASE = 'https://v3-api.china-qzxy.cn';
var QZXY_VERSION = '6.5.28';
var QZXY_CONFIG_KEYS = 'module_list,advertise_type,question_list,service_phone_list,banner_list_app,activity_list_app,aliCard_popup_config';
var CDN_QZXY_MD5 = 'https://cdn.jsdelivr.net/npm/blueimp-md5@2.19.0/js/md5.min.js';
var CDN_QZXY_MD5_BACKUP = 'https://cdn.bootcdn.net/ajax/libs/blueimp-md5/2.19.0/js/md5.min.js';
var QZXY_QR_ASSET = 'assets/jsQR.js?v=2.7.0';
var QZXY_SESSION_KEY = 'luoshitong_qzxy_session';
var QZXY_DEVICES_KEY = 'luoshitong_qzxy_devices';
var QZXY_REFRESH_MS = 30000;
var qzxySession = null;
var qzxyProjects = {};
var qzxyDevices = [];
var qzxyTimer = null;
var qzxySmsTimer = null;
var qzxyBusy = false;

function qzxySmsSecret(phone) {
  if (!/^\d{11}$/.test(String(phone || ''))) throw new Error('请输入 11 位手机号');
  if (typeof md5 !== 'function') throw new Error('短信签名库尚未加载，请重试');
  return md5(String(phone).slice(0, 3) + String(phone).slice(-4) + 'klcx');
}
function loadQzxyMd5() {
  if (typeof md5 === 'function') return Promise.resolve();
  return loadScript(CDN_QZXY_MD5).catch(function () { return loadScript(CDN_QZXY_MD5_BACKUP); });
}
function qzxyQuery(params) {
  return Object.keys(params || {}).filter(function (k) {
    return params[k] != null && params[k] !== '';
  }).map(function (k) {
    return encodeURIComponent(k) + '=' + encodeURIComponent(String(params[k]));
  }).join('&');
}
function qzxyAuthFields(target) {
  if (!qzxySession) throw new Error('请先登录趣智校园');
  target = target || {};
  var projectId = String(target.projectId || qzxySession.projectId || '');
  var accountId = projectId === String(qzxySession.projectId) ? qzxySession.accountId : qzxyProjects[projectId];
  if (!projectId || !accountId) throw new Error('这台设备所属项目不在当前账号下，请刷新登录后重试');
  return {
    loginCode: qzxySession.loginCode,
    userId: String(qzxySession.userId),
    accountId: String(accountId),
    projectId: projectId,
    telephone: String(qzxySession.telephone),
    telPhone: String(qzxySession.telephone),
    phoneSystem: 'android',
    version: QZXY_VERSION
  };
}
function qzxyFetch(path, method, data, target, useAuth) {
  var params = Object.assign({}, data || {});
  if (useAuth !== false) params = Object.assign(params, qzxyAuthFields(target));
  var headers = {};
  var url = QZXY_BASE + path;
  var opts = { method: method || 'GET', headers: headers, credentials: 'omit' };
  if (method === 'POST') {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    opts.body = qzxyQuery(params);
  } else {
    var qs = qzxyQuery(params);
    if (qs) url += (url.indexOf('?') >= 0 ? '&' : '?') + qs;
  }
  if (useAuth !== false && qzxySession) {
    headers['Config-Project'] = params.projectId;
    headers['Config-Keys'] = QZXY_CONFIG_KEYS;
  }
  var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  var timer = null;
  if (ctrl) {
    opts.signal = ctrl.signal;
    timer = setTimeout(function () { ctrl.abort(); }, 15000);
  }
  return fetch(url, opts).then(function (r) {
    if (timer) clearTimeout(timer);
    return r.text().then(function (text) {
      var json;
      try { json = JSON.parse(text); }
      catch (e) { throw new Error('趣智校园返回了非 JSON 数据（HTTP ' + r.status + '）'); }
      if (!r.ok) throw new Error('趣智校园请求失败（HTTP ' + r.status + '）');
      return json;
    });
  }).catch(function (e) {
    if (timer) clearTimeout(timer);
    if (e && (e.name === 'AbortError' || /abort/i.test(String(e.message)))) throw new Error('趣智校园请求超时，请换手机流量重试');
    if (/Failed to fetch|NetworkError|Network request failed/i.test(String(e && e.message))) {
      throw new Error('网络不通，请换手机流量后重试');
    }
    throw e;
  });
}
function qzxyErrorText(j) {
  if (!j) return '趣智校园没有返回数据';
  return j.errorMessage || j.message || ('错误码 ' + (j.errorCode == null ? '未知' : j.errorCode));
}
function qzxyAssertOk(j) {
  if (!j || !j.success) throw new Error(qzxyErrorText(j));
  return j;
}
function qzxyAuthExpired(message) {
  return /登录|token|失效|过期|认证|未登录|请重新/i.test(String(message || ''));
}
function qzxySetStatus(selector, text, isError) {
  var el = $(selector);
  if (!el) return;
  el.className = 'status-line' + (isError ? ' err' : '');
  el.textContent = text || '';
}
function qzxyHandleError(e, selector, prefix) {
  var message = (e && e.message) || String(e || '未知错误');
  if (qzxyAuthExpired(message)) {
    clearQzxySession();
    renderQzxyAuth();
    message = '登录已失效，请重新获取验证码登录';
  }
  qzxySetStatus(selector, (prefix || '') + message, true);
}
function clearQzxySession() {
  qzxySession = null;
  qzxyProjects = {};
  try { localStorage.removeItem(QZXY_SESSION_KEY); sessionStorage.removeItem(QZXY_SESSION_KEY); } catch (e) { /* 忽略 */ }
}
function restoreQzxySession() {
  if (qzxySession) return qzxySession;
  try {
    var raw = localStorage.getItem(QZXY_SESSION_KEY) || sessionStorage.getItem(QZXY_SESSION_KEY);
    if (raw) {
      qzxySession = JSON.parse(raw);
      if (qzxySession && qzxySession.loginCode) {
        localStorage.setItem(QZXY_SESSION_KEY, raw);
        sessionStorage.removeItem(QZXY_SESSION_KEY);
      } else qzxySession = null;
    }
  } catch (e) { qzxySession = null; }
  return qzxySession;
}
function saveQzxySession(data, phone) {
  var ua = data.userAccount || {};
  qzxySession = {
    loginCode: data.loginCode,
    userId: data.userId,
    accountId: ua.accountId,
    projectId: ua.projectId,
    telephone: data.telephone || phone,
    name: ua.name || ''
  };
  if (!qzxySession.loginCode || !qzxySession.userId || !qzxySession.accountId || !qzxySession.projectId) {
    qzxySession = null;
    throw new Error('登录返回缺少设备接口所需账户信息');
  }
  try { localStorage.setItem(QZXY_SESSION_KEY, JSON.stringify(qzxySession)); } catch (e) { /* 忽略 */ }
}
function loadQzxyDevices() {
  try {
    var list = JSON.parse(localStorage.getItem(QZXY_DEVICES_KEY) || '[]');
    qzxyDevices = Array.isArray(list) ? list.filter(function (d) { return d && d.snCode && d.macAddress; }) : [];
  } catch (e) { qzxyDevices = []; }
}
function saveQzxyDevices() {
  var safe = qzxyDevices.map(function (d) {
    return {
      deviceId: d.deviceId,
      deviceName: d.deviceName,
      snCode: d.snCode,
      macAddress: d.macAddress,
      projectId: d.projectId,
      bigTypeId: d.bigTypeId,
      bigTypeName: d.bigTypeName,
      smallTypeId: d.smallTypeId,
      smallTypeName: d.smallTypeName,
      communicationTypeId: d.communicationTypeId,
      isBle: d.isBle,
      withholdMoney: d.withholdMoney,
      onlineStatusId: d.onlineStatusId,
      state: d.state || 'unknown',
      stateText: d.stateText || '状态待查询'
    };
  });
  try { localStorage.setItem(QZXY_DEVICES_KEY, JSON.stringify(safe)); } catch (e) { /* 忽略 */ }
}
function normalizeQzxyMac(raw) {
  var text = String(raw || '').trim();
  var tokens = text.split(/[\s,;|]+/);
  for (var i = tokens.length - 1; i >= 0; i--) {
    var hex = tokens[i].replace(/[^0-9a-fA-F]/g, '').toUpperCase();
    if (hex.length === 12 && /^[0-9A-F]{12}$/.test(hex)) return hex;
  }
  var match = text.match(/(?:[0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}|[0-9a-fA-F]{12}/);
  return match ? match[0].replace(/[:-]/g, '').toUpperCase() : '';
}
function qzxyMacVariants(raw) {
  var canon = normalizeQzxyMac(raw);
  if (!canon) return [];
  var out = [canon.toLowerCase()];
  var first = parseInt(canon.slice(0, 2), 16);
  if (first & 0xC0) out.push(((first & 0x3F).toString(16).toUpperCase().padStart(2, '0') + canon.slice(2)).toLowerCase());
  out.push(canon);
  out.push(canon.match(/.{2}/g).join(':').toLowerCase());
  return out.filter(function (v, i) { return out.indexOf(v) === i; });
}
function qzxyDeviceType(device) {
  var name = String(device && device.deviceName || '');
  if (device && (device.bigTypeId === 5 || /饮水|直饮|开水机|开水器|冷水/.test(name))) return '饮水机';
  if (device && (device.bigTypeId === 7 || /吹风/.test(name))) return '吹风机';
  if (/洗手台/.test(name)) return '洗手台热水器';
  return '热水器';
}
function qzxyDeviceEmoji(type) {
  if (type === '饮水机') return '🚰';
  if (type === '吹风机') return '💨';
  if (type === '洗手台热水器') return '🪥';
  return '🚿';
}
function qzxyOnlineText(device) {
  if (device.onlineStatusId === 1) return '在线';
  if (device.onlineStatusId == null) return '在线状态未知';
  return '离线 / 维护';
}
function qzxyModeText(mode) {
  var yuan = mode.modeMoneyYuan != null ? Number(mode.modeMoneyYuan).toFixed(2) : (Number(mode.modeMoney || 0) / 1000).toFixed(2);
  var seconds = Number(mode.modeTimeQuantity || 0);
  var time = seconds ? Math.round(seconds / 60) + ' 分钟' : (mode.modeTimeMinute ? mode.modeTimeMinute + ' 分钟' : '时长未返回');
  return (mode.modeName || ('套餐 ' + mode.modeId)) + ' · ¥' + yuan + ' / ' + time;
}
function qzxyFindDevice(index) {
  var i = parseInt(index, 10);
  return i >= 0 && i < qzxyDevices.length ? qzxyDevices[i] : null;
}
function qzxyFindDeviceIndexBySn(sn) {
  for (var i = 0; i < qzxyDevices.length; i++) if (qzxyDevices[i].snCode === sn) return i;
  return -1;
}
function qzxyDeviceState(device) {
  if (device.state === 'busy') return { text: '使用中', cls: 'overdue' };
  if (device.state === 'idle') return { text: '空闲', cls: 'done' };
  if (device.state === 'unknown') return { text: device.stateText || '状态待查询', cls: '' };
  return { text: device.stateText || '状态待查询', cls: '' };
}
function renderQzxyAuth() {
  var logged = !!qzxySession;
  var login = $('#qzxy-login');
  var session = $('#qzxy-session');
  var main = $('#qzxy-main');
  if (login) login.hidden = logged;
  if (session) session.hidden = !logged;
  if (main) main.hidden = !logged;
  if (logged) {
    var account = $('#qzxy-account');
    if (account) {
      var masked = String(qzxySession.telephone || '').replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2');
      account.textContent = (qzxySession.name ? qzxySession.name + ' · ' : '') + masked +
        ' · 项目 ' + qzxySession.projectId;
    }
  }
}
function renderQzxyDevices() {
  var box = $('#qzxy-device-list');
  if (!box) return;
  if (!qzxyDevices.length) {
    box.innerHTML = '<div class="card"><div class="empty">还没有添加设备。扫描二维码或粘贴设备码后，这里会显示状态。</div></div>';
    return;
  }
  box.innerHTML = qzxyDevices.map(function (d, index) {
    var type = qzxyDeviceType(d);
    var st = qzxyDeviceState(d);
    var online = d.onlineStatusId === 1 ? 'qzxy-online' : (d.onlineStatusId == null ? 'muted' : 'qzxy-offline');
    var html = '<div class="card item qzxy-device">' +
      '<div class="item-top"><div class="item-title">' + qzxyDeviceEmoji(type) + ' ' + esc(d.deviceName || type) + '</div>' +
      '<span class="pill ' + st.cls + '">' + esc(st.text) + '</span></div>' +
      '<div class="item-sub qzxy-device-meta">' + esc(type) + ' · <span class="' + online + '">' + esc(qzxyOnlineText(d)) + '</span>' +
      ' · 项目 ' + esc(d.projectId || (qzxySession && qzxySession.projectId) || '') + '</div>';
    if (d.isBle) html += '<p class="hint">这台设备标记为蓝牙控制；当前网页只支持联网设备，请使用趣智校园 App 操作。</p>';
    if (type === '吹风机' && d.modes && d.modes.length) {
      html += '<div class="qzxy-mode-row"><select id="qzxy-mode-' + index + '">' +
        d.modes.map(function (m) {
          return '<option value="' + esc(m.modeId) + '">' + esc(qzxyModeText(m)) + '</option>';
        }).join('') + '</select><button class="btn btn-primary" data-qzxy-action="start" data-qzxy-index="' + index + '"' +
        (d.isBle ? ' disabled' : '') + '>开始吹风</button></div>';
    }
    html += '<div class="qzxy-device-actions">';
    if (!(type === '吹风机' && d.modes && d.modes.length)) {
      html += '<button class="btn btn-primary" data-qzxy-action="start" data-qzxy-index="' + index + '"' +
        (d.isBle ? ' disabled' : '') + '>' + (type === '饮水机' ? '开始接水' : '开始用水') + '</button>';
    }
    if (d.activeOrder && d.activeOrder.orderNo) {
      html += '<button class="btn btn-danger" data-qzxy-action="stop" data-qzxy-index="' + index + '">停止使用</button>';
    }
    html += '<button class="btn" data-qzxy-action="refresh" data-qzxy-index="' + index + '">刷新状态</button>' +
      '<button class="btn btn-danger" data-qzxy-action="remove" data-qzxy-index="' + index + '">移除</button></div></div>';
    return html;
  }).join('');
}
function qzxyRefreshWallet() {
  if (!qzxySession) return Promise.resolve();
  return qzxyFetch('/account/wallet', 'GET').then(function (j) {
    qzxyAssertOk(j);
    var account = $('#qzxy-account');
    if (account) {
      var masked = String(qzxySession.telephone || '').replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2');
      account.textContent = (qzxySession.name ? qzxySession.name + ' · ' : '') + masked +
        ' · 余额 ¥' + (j.data && j.data.money != null ? j.data.money : '--');
    }
  });
}
function loadQzxyProjects() {
  if (!qzxySession) return Promise.resolve();
  return qzxyFetch('/user/project/list', 'GET').then(function (j) {
    qzxyAssertOk(j);
    qzxyProjects = {};
    (Array.isArray(j.data) ? j.data : []).forEach(function (item) {
      if (item && item.projectId && item.accountId) qzxyProjects[String(item.projectId)] = String(item.accountId);
    });
  });
}
function qzxyUpdateDeviceState(device, j) {
  var occupied = j && j.errorCode === 307;
  if (occupied) {
    device.state = 'busy';
    device.stateText = '使用中';
    if (j.data && j.data.orderNo) {
      device.activeOrder = { orderNo: String(j.data.orderNo), isOwner: !!j.data.isOwner };
    }
    return;
  }
  if (!j || !j.success) throw new Error(qzxyErrorText(j));
  if (j.data && j.data.orderNo) {
    device.state = 'busy';
    device.stateText = j.data.isOwner ? '本人使用中' : '使用中';
    device.activeOrder = { orderNo: String(j.data.orderNo), isOwner: !!j.data.isOwner };
  } else if (qzxyDeviceType(device) === '吹风机' && device.activeOrder) {
    device.state = 'busy';
    device.stateText = '使用中（吹风机状态以订单为准）';
  } else {
    device.state = 'idle';
    device.stateText = '空闲';
    device.activeOrder = null;
  }
}
function qzxyQueryDevice(device) {
  return qzxyFetch('/order/tcpDevice/query/rateOrder/using', 'POST', {
    xfModel: 0,
    snCode: device.snCode
  }, device).then(function (j) {
    qzxyUpdateDeviceState(device, j);
    if (device.state === 'busy' && (!device.activeOrder || !device.activeOrder.orderNo) && j.data && j.data.isOwner) {
      return qzxyFetch('/order/tcpDevice/query/downRateResult', 'POST', {
        snCode: device.snCode
      }, device).then(function (r) {
        if (r && r.success && r.data && r.data.orderNo) {
          device.activeOrder = { orderNo: String(r.data.orderNo), isOwner: true };
        }
      });
    }
  });
}
function qzxyRefreshDevice(index, quiet) {
  var device = qzxyFindDevice(index);
  if (!device) return Promise.resolve();
  if (!quiet) qzxySetStatus('#qzxy-status', '正在刷新 ' + (device.deviceName || '设备') + '…');
  var prepare = qzxyDeviceType(device) === '吹风机' && (!device.modes || !device.modes.length)
    ? qzxyLoadModes(device)
    : Promise.resolve();
  return prepare.then(function () { return qzxyQueryDevice(device); }).then(function () {
    saveQzxyDevices();
    renderQzxyDevices();
    if (!quiet) qzxySetStatus('#qzxy-status', '设备状态已刷新');
  }).catch(function (e) {
    qzxyHandleError(e, quiet ? '#qzxy-device-status' : '#qzxy-status', '刷新失败：');
  });
}
function refreshQzxyDevices(quiet) {
  if (!qzxySession) return Promise.resolve();
  return Promise.all(qzxyDevices.map(function (d, i) {
    if (d.isBle) return Promise.resolve();
    return qzxyRefreshDevice(i, true);
  })).then(function () { saveQzxyDevices(); renderQzxyDevices(); });
}
function qzxyLoadModes(device) {
  if (qzxyDeviceType(device) !== '吹风机') return Promise.resolve();
  return qzxyFetch('/device/mode/list', 'GET', {
    smallTypeId: device.smallTypeId,
    deviceId: device.deviceId
  }, device).then(function (j) {
    qzxyAssertOk(j);
    device.modes = Array.isArray(j.data) ? j.data : [];
  });
}
function qzxyLookupDevice(code) {
  var variants = qzxyMacVariants(code);
  if (!variants.length) throw new Error('没有从二维码里找到 12 位设备 MAC');
  var i = 0;
  function next() {
    if (i >= variants.length) throw new Error('没有查到这台设备，请确认二维码属于本校趣智校园设备');
    var mac = variants[i++];
    return qzxyFetch('/device/info/mac', 'GET', { macAddress: mac }).then(function (j) {
      if (j && j.success && j.data && j.data.snCode) return j.data;
      if (j && j.errorCode === 8) throw new Error('登录已失效，请重新登录');
      return next();
    });
  }
  return Promise.resolve().then(next);
}
function qzxyAddDeviceFromCode(code) {
  if (!qzxySession) { qzxySetStatus('#qzxy-device-status', '请先登录趣智校园', true); return Promise.resolve(); }
  var status = '#qzxy-device-status';
  qzxySetStatus(status, '正在识别设备…');
  return qzxyLookupDevice(code).then(function (data) {
    data.macAddress = normalizeQzxyMac(data.macAddress || code);
    data.state = 'unknown';
    data.stateText = '状态待查询';
    var idx = qzxyFindDeviceIndexBySn(data.snCode);
    if (idx >= 0) qzxyDevices[idx] = data;
    else qzxyDevices.push(data);
    saveQzxyDevices();
    renderQzxyDevices();
    var added = idx >= 0 ? qzxyDevices[idx] : data;
    return qzxyLoadModes(added).then(function () { return qzxyQueryDevice(added); }).catch(function () { /* 状态稍后刷新 */ })
      .then(function () {
        saveQzxyDevices();
        renderQzxyDevices();
        qzxySetStatus(status, '已添加：' + (data.deviceName || data.snCode));
      });
  }).catch(function (e) { qzxyHandleError(e, status, '识别失败：'); });
}
function qzxyPollResult(device, attempt) {
  attempt = attempt || 0;
  return qzxyFetch('/order/tcpDevice/query/downRateResult', 'POST', {
    snCode: device.snCode
  }, device).then(function (j) {
    if (j && !j.success && qzxyAuthExpired(qzxyErrorText(j))) throw new Error(qzxyErrorText(j));
    var returnedSn = String(j && j.data && j.data.deviceSnCode || '').toUpperCase();
    var expected = [String(device.snCode || '').toUpperCase(), String(device.macAddress || '').toUpperCase()];
    var sameDevice = !returnedSn || expected.indexOf(returnedSn) >= 0;
    if (j && j.success && j.data && j.data.orderNo && sameDevice) {
      device.state = 'busy';
      device.stateText = '已启动';
      device.activeOrder = { orderNo: String(j.data.orderNo), isOwner: true };
      saveQzxyDevices();
      renderQzxyDevices();
      qzxySetStatus('#qzxy-status', '设备已启动。用完记得点「停止使用」。');
      return true;
    }
    if (attempt < 5) {
      return new Promise(function (resolve) {
        setTimeout(function () { resolve(qzxyPollResult(device, attempt + 1)); }, 700 + attempt * 350);
      });
    }
    device.state = 'unknown';
    device.stateText = '启动结果待确认';
    saveQzxyDevices();
    renderQzxyDevices();
    qzxySetStatus('#qzxy-status', '下单请求已发送，但没有确认到订单号。先打开趣智校园核对，不要重复下单。', true);
    return false;
  });
}
function qzxyStartDevice(index) {
  var device = qzxyFindDevice(index);
  if (!device || qzxyBusy) return Promise.resolve();
  if (device.isBle) { alert('这台设备是蓝牙设备，当前手机网页不支持，请用趣智校园 App 操作。'); return Promise.resolve(); }
  if (device.activeOrder && device.activeOrder.orderNo) {
    alert('这台设备已经有进行中的订单，请先停止，避免重复扣费。');
    return Promise.resolve();
  }
  var type = qzxyDeviceType(device);
  var body = { snCode: device.snCode };
  var path = '/order/tcpDevice/downRate/rateOrder';
  var message = '开始使用「' + (device.deviceName || type) + '」？\n\n将按趣智校园实时规则扣费';
  if (device.withholdMoney != null) message += '，当前预扣 ¥' + Number(device.withholdMoney).toFixed(2);
  message += '。请确认设备就在你面前。';
  if (type === '吹风机') {
    var sel = $('#qzxy-mode-' + index);
    var mode = (device.modes || []).filter(function (m) { return String(m.modeId) === String(sel && sel.value); })[0];
    if (!mode) { alert('先选择吹风套餐'); return Promise.resolve(); }
    path = '/order/tcpDevice/downRate/modeOrder';
    body.xfModel = mode.modeId;
    message = '开始使用「' + (device.deviceName || '吹风机') + '」？\n\n' + qzxyModeText(mode) + '\n\n确认后立即下单扣费。';
  } else {
    body.xfModel = 0;
  }
  if (!confirm(message)) return Promise.resolve();
  qzxyBusy = true;
  qzxySetStatus('#qzxy-status', '正在发送启动请求（不会自动重试）…');
  return qzxyFetch(path, 'POST', body, device).then(function (j) {
    qzxyAssertOk(j);
    return qzxyPollResult(device, 0);
  }).catch(function (e) {
    qzxyHandleError(e, '#qzxy-status', '启动失败：');
  }).then(function () { qzxyBusy = false; });
}
function qzxyStopDevice(index) {
  var device = qzxyFindDevice(index);
  if (!device || qzxyBusy) return Promise.resolve();
  if (!device.activeOrder || !device.activeOrder.orderNo) {
    alert('还不知道这笔订单号，请先点「刷新状态」。仍查不到就打开趣智校园核对。');
    return Promise.resolve();
  }
  if (!confirm('停止使用「' + (device.deviceName || '设备') + '」并结算？')) return Promise.resolve();
  qzxyBusy = true;
  qzxySetStatus('#qzxy-status', '正在发送停止请求…');
  return qzxyFetch('/order/tcpDevice/closeOrder', 'POST', {
    snCode: device.snCode,
    orderNo: device.activeOrder.orderNo
  }, device).then(function (j) {
    qzxyAssertOk(j);
    device.state = 'unknown';
    device.stateText = '停止请求已受理';
    saveQzxyDevices();
    renderQzxyDevices();
    qzxySetStatus('#qzxy-status', '停止请求已受理，请过几秒点「刷新状态」确认。');
  }).catch(function (e) {
    qzxyHandleError(e, '#qzxy-status', '停止失败：');
  }).then(function () { qzxyBusy = false; });
}
function qzxySendCode() {
  var phone = ($('#qzxy-phone').value || '').trim();
  if (!/^\d{11}$/.test(phone)) { alert('请输入 11 位手机号'); return; }
  var btn = $('#qzxy-send-code');
  if (btn && btn.disabled) return;
  if (btn) { btn.disabled = true; btn.textContent = '发送中…'; }
  qzxySetStatus('#qzxy-status', '正在向 ' + phone + ' 发送验证码…');
  loadQzxyMd5().then(function () {
    return qzxyFetch('/user/verification/code/get', 'GET', {
      telephone: phone,
      typeId: 3,
      platform: 1,
      secret: qzxySmsSecret(phone)
    }, null, false);
  }).then(function (j) {
    qzxyAssertOk(j);
    qzxySetStatus('#qzxy-status', '验证码已发送，请查看短信');
    var left = 60;
    if (qzxySmsTimer) clearInterval(qzxySmsTimer);
    if (btn) btn.textContent = left + ' 秒后重发';
    qzxySmsTimer = setInterval(function () {
      left--;
      if (left <= 0) {
        clearInterval(qzxySmsTimer); qzxySmsTimer = null;
        if (btn) { btn.disabled = false; btn.textContent = '重新发送'; }
      } else if (btn) btn.textContent = left + ' 秒后重发';
    }, 1000);
  }).catch(function (e) {
    if (btn) { btn.disabled = false; btn.textContent = '重新发送'; }
    qzxyHandleError(e, '#qzxy-status', '发送失败：');
  });
}
function qzxyLogin() {
  var phone = ($('#qzxy-phone').value || '').trim();
  var code = ($('#qzxy-sms-code').value || '').trim();
  if (!/^\d{11}$/.test(phone)) { alert('请输入 11 位手机号'); return; }
  if (!code) { alert('请输入短信验证码'); return; }
  qzxySetStatus('#qzxy-status', '正在登录趣智校园…');
  qzxyFetch('/user/registerAndLogin', 'POST', {
    telephone: phone,
    smsCode: code,
    type: 5,
    phoneSystem: 'android',
    version: QZXY_VERSION
  }, null, false).then(function (j) {
    qzxyAssertOk(j);
    saveQzxySession(j.data || {}, phone);
    renderQzxyAuth();
    qzxySetStatus('#qzxy-status', '登录成功，正在读取账户和设备…');
    return Promise.all([loadQzxyProjects(), qzxyRefreshWallet()]).then(function () {
      renderQzxyAuth();
      renderQzxyDevices();
      refreshQzxyDevices(true);
      startQzxyTimer();
      qzxySetStatus('#qzxy-status', '登录成功');
    });
  }).catch(function (e) {
    if (qzxySession && qzxyAuthExpired(e.message)) clearQzxySession();
    qzxyHandleError(e, '#qzxy-status', '登录失败：');
  });
}
function qzxyLogout() {
  if (!confirm('退出趣智校园登录？已添加的设备会保留，下次登录后还能继续查看。')) return;
  clearQzxySession();
  stopQzxyTimer();
  renderQzxyAuth();
  qzxySetStatus('#qzxy-status', '已退出登录');
}
function qzxyClearDevices() {
  if (!qzxyDevices.length) return;
  if (!confirm('移除全部已添加的趣智校园设备？')) return;
  qzxyDevices = [];
  saveQzxyDevices();
  renderQzxyDevices();
}
function decodeQzxyQrFile(file) {
  if (!file) return Promise.resolve('');
  function nativeDetect() {
    if (!('BarcodeDetector' in window) || typeof createImageBitmap !== 'function') return Promise.resolve('');
    return createImageBitmap(file).then(function (bitmap) {
      var detector;
      try { detector = new BarcodeDetector({ formats: ['qr_code'] }); }
      catch (e) { if (bitmap.close) bitmap.close(); return ''; }
      return detector.detect(bitmap).then(function (codes) {
        if (bitmap.close) bitmap.close();
        return codes && codes.length ? String(codes[0].rawValue || '') : '';
      });
    }).catch(function () { return ''; });
  }
  var imagePromise = null;
  function loadImage() {
    if (imagePromise) return imagePromise;
    imagePromise = new Promise(function (resolve, reject) {
      var img = new Image();
      var url = URL.createObjectURL(file);
      img.onload = function () { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('照片读取失败')); };
      img.src = url;
    });
    return imagePromise;
  }
  function drawQr(maxSide, mode, crop, rotate) {
    return loadImage().then(function (img) {
      var sourceW = img.naturalWidth || img.width;
      var sourceH = img.naturalHeight || img.height;
      if (!sourceW || !sourceH) throw new Error('照片尺寸无效');
      crop = crop || { x: 0, y: 0, w: 1, h: 1 };
      var sx = Math.round(sourceW * crop.x), sy = Math.round(sourceH * crop.y);
      var sw = Math.max(1, Math.round(sourceW * crop.w)), sh = Math.max(1, Math.round(sourceH * crop.h));
      var largest = Math.max(sw, sh);
      var scale = largest > maxSide ? maxSide / largest : Math.min(3, maxSide / largest);
      var w = Math.max(1, Math.round(sw * scale));
      var h = Math.max(1, Math.round(sh * scale));
      var canvas = document.createElement('canvas');
      var swap = rotate === 90 || rotate === 270;
      canvas.width = swap ? h : w;
      canvas.height = swap ? w : h;
      var ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('浏览器无法读取照片像素');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate((rotate || 0) * Math.PI / 180);
      ctx.drawImage(img, sx, sy, sw, sh, -w / 2, -h / 2, w, h);
      ctx.restore();
      if (mode) {
        var imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        var pixels = imageData.data;
        var min = 255, max = 0, i, gray;
        for (i = 0; i < pixels.length; i += 4) {
          gray = pixels[i] * 0.299 + pixels[i + 1] * 0.587 + pixels[i + 2] * 0.114;
          if (gray < min) min = gray;
          if (gray > max) max = gray;
        }
        var range = Math.max(1, max - min);
        for (i = 0; i < pixels.length; i += 4) {
          gray = pixels[i] * 0.299 + pixels[i + 1] * 0.587 + pixels[i + 2] * 0.114;
          var stretched = (gray - min) * 255 / range;
          var bit = mode === 2 ? (stretched > 150 ? 255 : 0) : stretched;
          pixels[i] = pixels[i + 1] = pixels[i + 2] = bit;
        }
        ctx.putImageData(imageData, 0, 0);
      }
      return canvas;
    });
  }
  return nativeDetect().then(function (nativeValue) {
    if (nativeValue) return nativeValue;
    return loadQzxyQrLibrary().then(function () {
      var crops = [
        { x: 0, y: 0, w: 1, h: 1 },
        { x: 0.15, y: 0.15, w: 0.7, h: 0.7 },
        { x: 0.25, y: 0.25, w: 0.5, h: 0.5 },
        { x: 0, y: 0, w: 0.65, h: 0.65 },
        { x: 0.35, y: 0, w: 0.65, h: 0.65 },
        { x: 0, y: 0.35, w: 0.65, h: 0.65 },
        { x: 0.35, y: 0.35, w: 0.65, h: 0.65 }
      ];
      var plans = [];
      [900, 1200, 700].forEach(function (size) {
        crops.forEach(function (crop) { plans.push({ size: size, mode: 0, crop: crop, rotate: 0 }); });
      });
      [0.65, 0.55, 0.45].forEach(function (tile) {
        [0, 0.15, 0.3, 0.45].forEach(function (x) {
          [0, 0.15, 0.3, 0.45, 0.55].forEach(function (y) {
            if (x + tile <= 1.01 && y + tile <= 1.01) {
              plans.push({ size: 900, mode: 0, crop: { x: x, y: y, w: tile, h: tile }, rotate: 0 });
            }
          });
        });
      });
      crops.slice(0, 3).forEach(function (crop) {
        plans.push({ size: 1200, mode: 1, crop: crop, rotate: 0 });
        plans.push({ size: 1200, mode: 2, crop: crop, rotate: 0 });
      });
      [90, 180, 270].forEach(function (rotate) {
        plans.push({ size: 1200, mode: 0, crop: crops[0], rotate: rotate });
        plans.push({ size: 1200, mode: 0, crop: crops[1], rotate: rotate });
      });
      var attempt = function (index) {
        if (index >= plans.length) return '';
        var plan = plans[index];
        return drawQr(plan.size, plan.mode, plan.crop, plan.rotate).then(function (canvas) {
          var ctx = canvas.getContext('2d', { willReadFrequently: true });
          var imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          var code = jsQR(imageData.data, imageData.width, imageData.height, {
            inversionAttempts: 'attemptBoth'
          });
          if (code && code.data) return String(code.data);
          return attempt(index + 1);
        }).catch(function () { return attempt(index + 1); });
      };
      return attempt(0);
    });
  }).then(function (value) {
    if (!value) throw new Error('照片里没有识别到清晰二维码，请靠近二维码重拍，或粘贴二维码原文');
    return value;
  });
}
var qzxyScanStream = null;
var qzxyScanTimer = null;
function stopQzxyScan() {
  if (qzxyScanTimer) { clearInterval(qzxyScanTimer); qzxyScanTimer = null; }
  if (qzxyScanStream) {
    qzxyScanStream.getTracks().forEach(function (track) { track.stop(); });
    qzxyScanStream = null;
  }
  var wrap = $('#qzxy-scan-wrap');
  var video = $('#qzxy-scan-video');
  if (video) video.srcObject = null;
  if (wrap) wrap.hidden = true;
}
function startQzxyScan() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    qzxySetStatus('#qzxy-device-status', '这个浏览器不支持摄像头扫码，请用拍照或选图识别', true);
    return;
  }
  stopQzxyScan();
  qzxySetStatus('#qzxy-device-status', '正在打开摄像头…');
  loadQzxyQrLibrary().then(function () {
    return navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      audio: false
    });
  }).then(function (stream) {
    qzxyScanStream = stream;
    var wrap = $('#qzxy-scan-wrap');
    var video = $('#qzxy-scan-video');
    wrap.hidden = false;
    video.srcObject = stream;
    return video.play();
  }).then(function () {
    qzxySetStatus('#qzxy-device-status', '摄像头已打开，对准设备二维码…');
    var video = $('#qzxy-scan-video');
    var canvas = document.createElement('canvas');
    qzxyScanTimer = setInterval(function () {
      if (!video.videoWidth || !video.videoHeight) return;
      var side = Math.min(video.videoWidth, video.videoHeight);
      var size = 900;
      canvas.width = size; canvas.height = size;
      var ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(video, (video.videoWidth - side) / 2, (video.videoHeight - side) / 2, side, side, 0, 0, size, size);
      var imageData = ctx.getImageData(0, 0, size, size);
      var code = jsQR(imageData.data, size, size, { inversionAttempts: 'attemptBoth' });
      if (code && code.data) {
        var value = String(code.data);
        stopQzxyScan();
        $('#qzxy-device-code').value = value;
        qzxySetStatus('#qzxy-device-status', '扫码成功，正在添加设备…');
        qzxyAddDeviceFromCode(value);
      }
    }, 220);
  }).catch(function (err) {
    stopQzxyScan();
    var denied = err && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError');
    qzxySetStatus('#qzxy-device-status', denied ? '摄像头权限被拒绝，请在浏览器设置里允许摄像头，或用拍照识别' : '摄像头打开失败，请用拍照或选图识别', true);
  });
}
function loadQzxyQrLibrary() {
  if (typeof jsQR === 'function') return Promise.resolve();
  return loadScript(QZXY_QR_ASSET).then(function () {
    if (typeof jsQR !== 'function') throw new Error('二维码识别库加载失败');
  });
}
function startQzxyTimer() {
  stopQzxyTimer();
  if (!qzxySession || !qzxyDevices.length) return;
  qzxyTimer = setInterval(function () { refreshQzxyDevices(true); }, QZXY_REFRESH_MS);
}
function stopQzxyTimer() {
  if (qzxyTimer) { clearInterval(qzxyTimer); qzxyTimer = null; }
}
function enterQzxy() {
  restoreQzxySession();
  loadQzxyDevices();
  renderQzxyAuth();
  renderQzxyDevices();
  if (!qzxySession) {
    qzxySetStatus('#qzxy-status', '先用趣智校园绑定手机号接收验证码登录。');
    return;
  }
  qzxySetStatus('#qzxy-status', '正在同步账户信息…');
  Promise.all([loadQzxyProjects(), qzxyRefreshWallet()]).then(function () {
    renderQzxyAuth();
    return refreshQzxyDevices(true);
  }).then(function () {
    startQzxyTimer();
    qzxySetStatus('#qzxy-status', '账户和设备状态已同步');
  }).catch(function (e) { qzxyHandleError(e, '#qzxy-status', '同步失败：'); });
}

/* ---------- 切换 / 渲染 ---------- */
function renderAll() {
  renderToday(); renderSchedule(); renderHomework(); renderGrades(); renderParcels(); renderPower(); renderWash(); renderStudyExtras(); renderSettings(); applyPanelOrder();
}
/* 板块结构（方案 B）：底部导航 4 个——今日 / 学习 / 生活 / 我的；
   子视图归属：课表·作业·成绩属学习；洗衣·趣智设备·快递·电费属生活；
   导入·关于·数据备份属我的。导航高亮跟所属 hub 走。 */
var HUB_OF = {
  today: 'today', study: 'study', life: 'life', mine: 'mine',
  schedule: 'study', homework: 'study', grades: 'study',
  laundry: 'life', qzxy: 'life', parcels: 'life', electricity: 'life',
  import: 'mine', about: 'mine', data: 'mine',
  author: 'mine', feedback: 'mine', tip: 'mine'
};
function switchView(name) {
  if (name === 'author' && currentViewName !== 'author') {
    authorReturnView = currentViewName === 'mine' ? 'mine' : 'today';
    var backBtn = $('#author-back');
    if (backBtn) {
      backBtn.setAttribute('data-back', authorReturnView);
      backBtn.textContent = authorReturnView === 'mine' ? '‹ 返回我的' : '‹ 返回今日';
    }
  }
  var apply = function () {
    currentViewName = name;
    $$('.view').forEach(function (v) { v.classList.toggle('active', v.id === 'view-' + name); });
    var hub = HUB_OF[name] || name;
    $$('#tabbar button').forEach(function (b) {
      var active = b.getAttribute('data-view') === hub;
      b.classList.toggle('active', active);
      b.setAttribute('aria-current', active ? 'page' : 'false');
    });
    if (name === 'today') renderToday();
    if (name === 'study') { renderStudyExtras(); applyPanelOrder(); }
    if (name === 'life') applyPanelOrder();
    if (name === 'mine') renderSettings();
    if (name === 'schedule') renderSchedule();
    if (name === 'homework') renderHomework();
    if (name === 'grades') renderGrades();
    if (name === 'import') renderImport();
    if (name === 'parcels') renderParcels();
    if (name === 'electricity') { renderPower(); renderWash(); }
    if (name === 'laundry') enterLaundry();
    else stopLaundryTimer(); // 离开洗衣页停掉 60 秒自动刷新
    if (name === 'qzxy') enterQzxy();
    else stopQzxyTimer();
    if (window.scrollTo) window.scrollTo(0, 0);
  };
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var finePointer = window.matchMedia && window.matchMedia('(pointer: fine)').matches;
  if (document.startViewTransition && !reduce && finePointer) document.startViewTransition(apply);
  else apply();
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

/* ---------- 奶蛙桌宠交互（Web 适配） ---------- */
var LS_MASCOT_KEY = 'luoshitong_mascot_v1';
var mascotAudio = null;
var mascotTapTimer = null;
var mascotLastTapAt = 0;
var mascotDrag = null;
var mascotSettings = null;
var mascotMenu = null;
var MASCOT_IDLE_SRC = 'assets/naiwa.webp';
var MASCOT_LAUGH_SRC = 'assets/naiwa-laugh.webp?v=2.7.0';
var MASCOT_LAUGH_AUDIO_SRC = 'assets/naiwa-laugh.mp3?v=2.7.0';
var MASCOT_LAUGH_MS = 17000;
var mascotLaughing = false;
var mascotLaughLoading = false;
var mascotLaughAudioEl = null;
var mascotLaughTimer = null;
var mascotLaughImgReady = false;
var mascotLookTimer = null;
var mascotLookHold = false;
var mascotSuppressTapUntil = 0;
var mascotPointerDownAt = 0;
function mascotSide() { return $('#brand-side'); }
function readMascotSettings() {
  try {
    var raw = localStorage.getItem(LS_MASCOT_KEY);
    if (raw) {
      var obj = JSON.parse(raw);
      if (obj && typeof obj === 'object') return obj;
    }
  } catch (e) { /* 损坏则重置 */ }
  return { x: null, y: null, size: 'standard', sound: true, lying: false, hidden: false };
}
function saveMascotSettings() {
  try { localStorage.setItem(LS_MASCOT_KEY, JSON.stringify(mascotSettings)); } catch (e) { /* 忽略 */ }
}
function applyMascotSettings() {
  var side = mascotSide();
  if (!side) return;
  var s = mascotSettings;
  if (s.x != null && s.y != null) {
    side.classList.add('floating');
    side.style.left = s.x + 'px';
    side.style.top = s.y + 'px';
    side.style.right = 'auto';
  }
  side.classList.toggle('size-small', s.size === 'small');
  side.classList.toggle('size-large', s.size === 'large');
  side.classList.toggle('lying', !!s.lying);
  side.classList.toggle('mascot-hidden', !!s.hidden);
  var reveal = $('.mascot-reveal');
  if (reveal) reveal.hidden = !s.hidden;
}
function ensureMascotPosition() {
  var side = mascotSide();
  if (!side || mascotSettings.x != null) return;
  var r = side.getBoundingClientRect();
  mascotSettings.x = Math.round(r.left);
  mascotSettings.y = Math.round(r.top);
  saveMascotSettings();
  applyMascotSettings();
}
function mascotBurst(text) {
  var side = mascotSide();
  if (!side) return;
  var b = document.createElement('span');
  b.className = 'mascot-laugh-burst';
  b.textContent = text;
  side.appendChild(b);
  setTimeout(function () { if (b.parentNode) b.parentNode.removeChild(b); }, 1600);
}
function mascotPlayLaugh(long) {
  try {
    if (!mascotSettings || mascotSettings.sound === false) return;
    var Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!mascotAudio) mascotAudio = new Ctx();
    if (mascotAudio.state === 'suspended') mascotAudio.resume();
    var bursts = long
      ? [[0, .16, 250], [.2, .16, 290], [.42, .18, 340], [.66, .16, 290], [.88, .2, 370], [1.12, .16, 275], [1.34, .22, 410], [1.6, .18, 300], [1.84, .24, 440], [2.12, .18, 310]]
      : [[0, .14, 240], [.18, .14, 280], [.38, .2, 330], [.62, .16, 260]];
    bursts.forEach(function (b) {
      var osc = mascotAudio.createOscillator();
      var gain = mascotAudio.createGain();
      var t0 = mascotAudio.currentTime + b[0];
      osc.type = 'square';
      osc.frequency.setValueAtTime(b[2], t0);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.12, t0 + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + b[1]);
      osc.connect(gain);
      gain.connect(mascotAudio.destination);
      osc.start(t0);
      osc.stop(t0 + b[1] + 0.04);
    });
  } catch (e) { /* 无音频支持时静默跳过 */ }
}
function mascotPoke() {
  var side = mascotSide();
  if (!side) return;
  side.classList.remove('laugh-big', 'stand-up');
  side.classList.add('poked');
  setTimeout(function () { side.classList.remove('poked'); }, 520);
}
function mascotStand() {
  var side = mascotSide();
  if (!side) return;
  side.classList.remove('lying', 'laugh-big');
  side.classList.add('stand-up');
  mascotSettings.lying = false;
  saveMascotSettings();
  setTimeout(function () { side.classList.remove('stand-up'); }, 420);
}
function mascotLaughImg() {
  var side = mascotSide();
  return side ? side.querySelector('.brand-logo') : null;
}
function mascotRestoreIdle() {
  var side = mascotSide();
  var img = mascotLaughImg();
  if (side) side.classList.remove('laugh-real', 'laugh-big');
  if (img && img.getAttribute('src') !== MASCOT_IDLE_SRC) img.src = MASCOT_IDLE_SRC;
}
function mascotFinishLaugh() {
  if (mascotLaughTimer) { clearTimeout(mascotLaughTimer); mascotLaughTimer = null; }
  mascotLaughing = false;
  mascotLaughLoading = false;
  if (mascotLaughAudioEl) { try { mascotLaughAudioEl.pause(); mascotLaughAudioEl.currentTime = 0; } catch (e) {} }
  mascotRestoreIdle();
  var side = mascotSide();
  if (side && !mascotSettings.hidden) {
    side.classList.add('lying');
    mascotSettings.lying = true;
    saveMascotSettings();
  }
}
function mascotStartLaugh() {
  var side = mascotSide();
  var img = mascotLaughImg();
  if (!side || !img) return;
  mascotLaughLoading = false;
  mascotLaughing = true;
  side.classList.remove('lying', 'poked', 'stand-up');
  side.classList.add('laugh-real');
  img.src = MASCOT_LAUGH_SRC;
  mascotBurst('😂 哈哈哈哈');
  if (mascotSettings.sound !== false) {
    try {
      if (!mascotLaughAudioEl) {
        mascotLaughAudioEl = new Audio(MASCOT_LAUGH_AUDIO_SRC);
        mascotLaughAudioEl.preload = 'auto';
        mascotLaughAudioEl.addEventListener('ended', function () { if (mascotLaughing) mascotFinishLaugh(); });
      }
      mascotLaughAudioEl.currentTime = 0;
      var p = mascotLaughAudioEl.play();
      if (p && p.catch) p.catch(function () { /* 自动播放被拦时只放动画 */ });
    } catch (e) { /* 无音频支持时只放动画 */ }
  }
  if (mascotLaughTimer) clearTimeout(mascotLaughTimer);
  mascotLaughTimer = setTimeout(function () { if (mascotLaughing) mascotFinishLaugh(); }, MASCOT_LAUGH_MS);
}
function mascotBigLaugh() {
  var side = mascotSide();
  if (!side) return;
  if (mascotTapTimer) { clearTimeout(mascotTapTimer); mascotTapTimer = null; }
  mascotLastTapAt = 0;
  if (mascotLaughing || mascotLaughLoading) { mascotStopLaugh(); return; }
  if (mascotLaughImgReady) { mascotStartLaugh(); return; }
  // 懒加载：首次大笑才拉 1.3M 动画图，等图就绪再图声同步开播
  mascotLaughLoading = true;
  mascotBurst('😂 …');
  var pre = new Image();
  pre.onload = function () {
    mascotLaughImgReady = true;
    if (mascotLaughLoading) mascotStartLaugh();
  };
  pre.onerror = function () {
    // 素材加载失败：退回 CSS 大笑 + 合成笑声
    mascotLaughLoading = false;
    side.classList.remove('lying', 'poked', 'stand-up');
    void side.offsetWidth;
    side.classList.add('laugh-big');
    mascotBurst('😂 哈哈哈哈');
    mascotPlayLaugh(true);
    setTimeout(function () {
      if (!side.classList.contains('laugh-big')) return;
      side.classList.remove('laugh-big');
      side.classList.add('lying');
      mascotSettings.lying = true;
      saveMascotSettings();
    }, 3600);
  };
  pre.src = MASCOT_LAUGH_SRC;
}
function mascotStopLaugh() {
  var side = mascotSide();
  if (!side) return;
  if (mascotLaughTimer) { clearTimeout(mascotLaughTimer); mascotLaughTimer = null; }
  mascotLaughing = false;
  mascotLaughLoading = false;
  if (mascotLaughAudioEl) { try { mascotLaughAudioEl.pause(); mascotLaughAudioEl.currentTime = 0; } catch (e) {} }
  mascotRestoreIdle();
  mascotStand();
}
function mascotHandleTap() {
  var side = mascotSide();
  if (!side || mascotSettings.hidden) return;
  if (side.classList.contains('lying')) { mascotStand(); return; }
  var now = Date.now();
  if (now - mascotLastTapAt < 450) {
    mascotLastTapAt = 0;
    if (mascotTapTimer) { clearTimeout(mascotTapTimer); mascotTapTimer = null; }
    mascotBigLaugh();
    return;
  }
  mascotLastTapAt = now;
  if (mascotLaughing || mascotLaughLoading) {
    mascotTapTimer = setTimeout(function () { mascotLastTapAt = 0; mascotTapTimer = null; }, 340);
    return;
  }
  mascotPoke();
  mascotTapTimer = setTimeout(function () {
    mascotLastTapAt = 0;
    mascotTapTimer = null;
    switchView('author');
  }, 340);
}
function mascotLookAt(x, y, strong) {
  var side = mascotSide();
  if (!side || mascotDrag || mascotLaughing || side.classList.contains('lying') || mascotSettings.hidden) return;
  var r = side.getBoundingClientRect();
  var dx = x - (r.left + r.width / 2);
  var dy = y - (r.top + r.height / 2);
  var lean = strong ? 9 : 5;
  var tx = Math.max(-lean, Math.min(lean, dx / 16));
  var ty = Math.max(-7, Math.min(7, dy / 22));
  var ang = Math.max(-14, Math.min(14, dx / 13));
  side.style.transform = 'translate(' + tx.toFixed(1) + 'px,' + ty.toFixed(1) + 'px) rotate(' + ang.toFixed(1) + 'deg)';
  if (strong) {
    // 指针在左侧时翻转朝向，眼睛明确看向点击处
    side.style.setProperty('--look-flip', dx < -24 ? -1 : 1);
    mascotLookHold = true;
    if (mascotLookTimer) clearTimeout(mascotLookTimer);
    mascotLookTimer = setTimeout(function () {
      mascotLookHold = false;
      mascotLookTimer = null;
      var s = mascotSide();
      if (s && !mascotDrag) { s.style.transform = ''; s.style.setProperty('--look-flip', 1); }
    }, 1400);
  }
}
function mascotTrackEyes(x, y) {
  if (mascotLookHold) return; // 点击朝向停留期间不被移动覆盖
  mascotLookAt(x, y, false);
}
function mascotDragStart(e) {
  if (e.button && e.button !== 0) return;
  var side = mascotSide();
  if (!side) return;
  if (e.target.closest && e.target.closest('.mascot-menu')) return;
  var r = side.getBoundingClientRect();
  mascotDrag = { id: e.pointerId, startX: e.clientX, startY: e.clientY, left: r.left, top: r.top, moved: false };
  if (side.setPointerCapture) { try { side.setPointerCapture(e.pointerId); } catch (err) {} }
  side.style.transform = ''; side.style.setProperty('--look-flip', 1); mascotLookHold = false;
  side.classList.add('dragging');
}
function mascotDragMove(e) {
  if (!mascotDrag || e.pointerId !== mascotDrag.id) return;
  var dx = e.clientX - mascotDrag.startX;
  var dy = e.clientY - mascotDrag.startY;
  if (Math.abs(dx) > 8 || Math.abs(dy) > 8) mascotDrag.moved = true;
  var side = mascotSide();
  var left = Math.max(4, Math.min(window.innerWidth - side.offsetWidth - 4, mascotDrag.left + dx));
  var top = Math.max(4, Math.min(window.innerHeight - side.offsetHeight - 4, mascotDrag.top + dy));
  side.classList.add('floating');
  side.style.left = left + 'px';
  side.style.top = top + 'px';
  side.style.right = 'auto';
}
function mascotDragEnd(e) {
  if (!mascotDrag || e.pointerId !== mascotDrag.id) return;
  var side = mascotSide();
  side.classList.remove('dragging');
  var moved = mascotDrag.moved;
  mascotDrag = null;
  if (moved) {
    var r = side.getBoundingClientRect();
    mascotSettings.x = Math.round(r.left);
    mascotSettings.y = Math.round(r.top);
    saveMascotSettings();
  }
}
function mascotOpenMenu(e) {
  mascotSuppressTapUntil = Date.now() + 800; // 右键/长按开菜单后，紧随的 pointerup 不算单击
  if (mascotTapTimer) { clearTimeout(mascotTapTimer); mascotTapTimer = null; mascotLastTapAt = 0; }
  e.preventDefault();
  e.stopPropagation();
  var old = $('.mascot-menu');
  if (old) old.remove();
  var menu = document.createElement('div');
  menu.className = 'mascot-menu';
  var soundLabel = mascotSettings.sound ? '笑声：开启' : '笑声：关闭';
  menu.innerHTML =
    '<button data-mascot-act="laugh">捧腹大笑（双击）</button>' +
    '<button data-mascot-act="stop">停止大笑 / 站起来</button>' +
    '<button data-mascot-act="sound">' + soundLabel + '</button>' +
    '<button data-mascot-act="size-small">大小：小</button>' +
    '<button data-mascot-act="size-standard">大小：标准</button>' +
    '<button data-mascot-act="size-large">大小：大</button>' +
    '<button data-mascot-act="corner">回到右上角</button>' +
    '<button data-mascot-act="hide">隐藏奶娃</button>';
  menu.style.left = Math.min(e.clientX, window.innerWidth - 176) + 'px';
  menu.style.top = Math.min(e.clientY, window.innerHeight - 320) + 'px';
  document.body.appendChild(menu);
  requestAnimationFrame(function () { menu.classList.add('open'); });
  menu.addEventListener('click', function (ev) {
    var btn = ev.target.closest ? ev.target.closest('[data-mascot-act]') : null;
    if (!btn) return;
    var act = btn.getAttribute('data-mascot-act');
    if (act === 'laugh') mascotBigLaugh();
    if (act === 'stop') mascotStopLaugh();
    if (act === 'sound') { mascotSettings.sound = !mascotSettings.sound; saveMascotSettings(); if (!mascotSettings.sound && mascotLaughAudioEl) { try { mascotLaughAudioEl.pause(); } catch (e) {} } }
    if (act === 'size-small') { mascotSettings.size = 'small'; saveMascotSettings(); applyMascotSettings(); }
    if (act === 'size-standard') { mascotSettings.size = 'standard'; saveMascotSettings(); applyMascotSettings(); }
    if (act === 'size-large') { mascotSettings.size = 'large'; saveMascotSettings(); applyMascotSettings(); }
    if (act === 'corner') {
      mascotSettings.x = null; mascotSettings.y = null;
      var side = mascotSide();
      side.classList.remove('floating');
      side.style.left = ''; side.style.top = ''; side.style.right = '';
      saveMascotSettings();
    }
    if (act === 'hide') { if (mascotLaughing || mascotLaughLoading) mascotStopLaugh(); mascotSettings.hidden = true; saveMascotSettings(); applyMascotSettings(); }
    menu.remove();
  });
  var close = function (ev) { if (!menu.contains(ev.target)) { menu.remove(); document.removeEventListener('pointerdown', close, true); } };
  setTimeout(function () { document.addEventListener('pointerdown', close, true); }, 0);
}
function mascotReveal() {
  mascotSettings.hidden = false;
  saveMascotSettings();
  applyMascotSettings();
}

function bindEvents() {
  $('#onboarding-skip').addEventListener('click', function () { dismissOnboarding(true); });
  $('#onboarding-back').addEventListener('click', function () { setOnboardingStep(onboardingState.step - 1); });
  $('#onboarding-next').addEventListener('click', onboardingNext);
  var onbSearch = $('#onboarding-search');
  if (onbSearch) onbSearch.addEventListener('input', function () {
    var q = onbSearch.value.trim();
    $$('#onboarding-options .onboarding-option').forEach(function (b) {
      b.style.display = (!q || b.textContent.indexOf(q) >= 0) ? '' : 'none';
    });
  });
  $('#onboarding-options').addEventListener('click', function (e) {
    var option = e.target.closest ? e.target.closest('.onboarding-option') : null;
    if (!option) return;
    if (option.hasAttribute('data-onb-college')) {
      onboardingState.college = option.getAttribute('data-onb-college');
      onboardingState.major = '';
      onboardingState.classId = '';
      setOnboardingStep(2);
      return;
    } else if (option.hasAttribute('data-onb-major')) {
      onboardingState.major = option.getAttribute('data-onb-major');
      onboardingState.classId = '';
      setOnboardingStep(3);
      return;
    } else if (option.hasAttribute('data-onb-class')) {
      onboardingState.classId = option.getAttribute('data-onb-class');
    }
    renderOnboarding();
  });

  $$('#tabbar button').forEach(function (b) {
    b.addEventListener('click', function () { switchView(b.getAttribute('data-view')); });
  });
  $$('[data-goto]').forEach(function (el) {
    if (el.id === 'brand-side') return; // 奶娃自己管理点击，避免双重跳转
    el.addEventListener('click', function () { switchView(el.getAttribute('data-goto')); });
  });
  var mascot = mascotSide();
  mascot.addEventListener('pointerdown', function (e) {
    mascotPointerDownAt = Date.now();
    mascotDragStart(e);
  });
  mascot.addEventListener('pointerup', function (e) {
    var wasDrag = !!(mascotDrag && mascotDrag.moved);
    mascotDragEnd(e);
    if (e.button && e.button !== 0) return; // 右键/中键松开不触发单击跳转
    if (Date.now() < mascotSuppressTapUntil) return; // 长按已开菜单
    if (e.pointerType === 'touch' && Date.now() - mascotPointerDownAt > 500) return; // 长按
    if (!wasDrag) mascotHandleTap();
  });
  mascot.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); mascotHandleTap(); }
  });
  mascot.addEventListener('contextmenu', mascotOpenMenu);
  $('#mascot-reveal').addEventListener('click', mascotReveal);
  document.addEventListener('pointerdown', function (e) {
    if (e.target.closest && e.target.closest('.mascot-menu')) return;
    mascotLookAt(e.clientX, e.clientY, true);
  });
  document.addEventListener('pointermove', function (e) {
    if (mascotDrag) mascotDragMove(e);
    else mascotTrackEyes(e.clientX, e.clientY);
  });
  document.addEventListener('fullscreenchange', function () {
    var side = mascotSide();
    if (!side) return;
    side.classList.toggle('fullscreen-hidden', !!document.fullscreenElement);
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
    if (!title) { alert('先填作业内容'); return; }
    if (!deadline) { alert('先选截止时间'); return; }
    DB.homework.push({ id: uid(), course: $('#hw-course').value, title: title, deadline: new Date(deadline).toISOString(), done: false });
    saveDB(); $('#hw-title').value = ''; $('#hw-deadline').value = '';
    renderHomework(); renderToday();
  });
  $('#grade-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var score = parseFloat($('#grade-score').value);
    var credit = parseFloat($('#grade-credit').value);
    if (isNaN(score)) { alert('先填分数'); return; }
    if (score < 0 || score > 100) { alert('分数要在 0–100 之间'); return; }
    if (isNaN(credit) || credit <= 0) { alert('学分要大于 0'); return; }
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
    var payload = JSON.parse(JSON.stringify(DB));
    payload._backup = {
      app: 'luoshitong', version: 2,
      classId: currentClassId || null,
      localClasses: LOCAL_CLASSES,
      laundryPointId: laundryPointId || null,
      courseEdits: loadCourseEdits(),
      notes: loadNotes(),
      powerHistory: loadPowerHistory(),
      theme: themeSetting(),
      panelOrder: loadPanelOrder(),
      semesterStart: semesterStartKey() || null,
      exportedAt: new Date().toISOString()
    };
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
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
        var backup = (data._backup && typeof data._backup === 'object') ? data._backup : null;
        delete data._backup;
        DB = data;
        if (!DB.power) DB.power = defaultDB().power;
        if (!DB.washLog) DB.washLog = [];
        if (!DB.parcels) DB.parcels = [];
        saveDB();
        if (backup) {
          if (Array.isArray(backup.localClasses)) {
            LOCAL_CLASSES = backup.localClasses.filter(function (c) {
              return c && c.id && c.name && c.data && Array.isArray(c.data.courses);
            });
            saveLocalClasses();
          }
          if (backup.laundryPointId) {
            laundryPointId = parseInt(backup.laundryPointId, 10) || null;
            if (laundryPointId) { try { localStorage.setItem(LS_LAUNDRY_POINT, String(laundryPointId)); } catch (e) { /* 忽略 */ } }
          }
          try {
            if (backup.courseEdits) localStorage.setItem(LS_COURSE_EDITS_KEY, JSON.stringify(backup.courseEdits));
            if (Array.isArray(backup.notes)) localStorage.setItem(LS_NOTES_KEY, JSON.stringify(backup.notes));
            if (Array.isArray(backup.powerHistory)) localStorage.setItem(LS_POWER_HISTORY_KEY, JSON.stringify(backup.powerHistory));
            if (backup.theme) localStorage.setItem(LS_THEME_KEY, backup.theme);
            if (backup.panelOrder) localStorage.setItem(LS_PANEL_ORDER_KEY, JSON.stringify(backup.panelOrder));
            if (backup.semesterStart) localStorage.setItem(LS_SEMESTER_START_KEY, backup.semesterStart);
          } catch (e) { /* 忽略 */ }
          applyTheme(); applySemesterStart(); updateHeaderDate(); viewWeek = currentWeek;
          renderClassSelect();
          if (backup.classId && findClass(backup.classId)) {
            loadClass(backup.classId).catch(function () { renderAll(); });
          } else {
            renderAll();
          }
        } else {
          renderAll();
        }
        alert('导入成功');
      } catch (err) { alert('导入失败：文件不是漯食通的备份'); }
    };
    r.readAsText(f);
    e.target.value = '';
  });
  $('#btn-clear').addEventListener('click', function () {
    if (!confirm('确定清空全部数据吗？会删掉：作业、成绩、快递、电费与消费记录、已选班级、本地导入的课表、洗衣点位、奶娃设置、趣智校园登录与已添加设备，并回到新访客状态。建议先导出备份。')) return;
    DB = defaultDB();
    saveDB();
    LOCAL_CLASSES = [];
    laundryPointId = null;
    laundryPoints = [];
    laundryPointsAttempted = false;
    stopLaundryTimer();
    [LS_LOCAL_CLASSES_KEY, LS_LAUNDRY_POINT, LS_LAUNDRY_POINTS, LS_MASCOT_KEY, LS_ONBOARDING_KEY, QZXY_SESSION_KEY, QZXY_DEVICES_KEY, LS_COURSE_EDITS_KEY, LS_NOTES_KEY, LS_POWER_HISTORY_KEY, LS_THEME_KEY, LS_PANEL_ORDER_KEY, LS_SEMESTER_START_KEY].forEach(function (k) {
      try { localStorage.removeItem(k); } catch (e) { /* 忽略 */ }
    });
    if (mascotLaughing || mascotLaughLoading) mascotStopLaugh();
    mascotSettings = readMascotSettings();
    var side = mascotSide();
    if (side) {
      side.classList.remove('floating', 'lying', 'size-small', 'size-large', 'mascot-hidden');
      side.style.left = ''; side.style.top = ''; side.style.right = ''; side.style.transform = '';
    }
    applyMascotSettings();
    applyTheme();
    WEEK1 = parseDateKey(DEFAULT_WEEK1_KEY);
    updateHeaderDate();
    viewWeek = currentWeek;
    applyPanelOrder();
    clearClass(); // 清已选班级并重渲染
    renderLaundryPoints();
    alert('已清空，回到新访客状态。刷新页面会重新出现新手引导。');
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
    laundryPointsAttempted = false;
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

  /* 趣智校园设备 */
  $('#qzxy-send-code').addEventListener('click', qzxySendCode);
  $('#qzxy-login-btn').addEventListener('click', qzxyLogin);
  $('#qzxy-sms-code').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') qzxyLogin();
  });
  $('#qzxy-wallet-refresh').addEventListener('click', function () {
    qzxySetStatus('#qzxy-status', '正在刷新余额…');
    qzxyRefreshWallet().then(function () { qzxySetStatus('#qzxy-status', '余额已刷新'); })
      .catch(function (e) { qzxyHandleError(e, '#qzxy-status', '余额刷新失败：'); });
  });
  $('#qzxy-logout').addEventListener('click', qzxyLogout);
  $('#qzxy-scan-btn').addEventListener('click', startQzxyScan);
  $('#qzxy-scan-stop').addEventListener('click', stopQzxyScan);
  $('#qzxy-qr-file').addEventListener('change', function (e) {
    var file = e.target.files[0];
    if (file) {
      qzxySetStatus('#qzxy-device-status', '正在识别二维码…');
      decodeQzxyQrFile(file).then(function (value) {
        if (!value) return;
        $('#qzxy-device-code').value = value;
        return qzxyAddDeviceFromCode(value);
      }).catch(function (err) {
        qzxySetStatus('#qzxy-device-status', '二维码识别失败：' + ((err && err.message) || '请粘贴二维码原文'), true);
      });
    }
    e.target.value = '';
  });
  $('#qzxy-device-add').addEventListener('click', function () {
    var code = ($('#qzxy-device-code').value || '').trim();
    if (!code) { alert('请输入二维码原文或设备 MAC'); return; }
    qzxyAddDeviceFromCode(code);
  });
  $('#qzxy-device-code').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') $('#qzxy-device-add').click();
  });
  $('#qzxy-device-clear').addEventListener('click', qzxyClearDevices);
  $('#qzxy-device-list').addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('[data-qzxy-action]') : null;
    if (!btn) return;
    var action = btn.getAttribute('data-qzxy-action');
    var index = parseInt(btn.getAttribute('data-qzxy-index'), 10);
    if (action === 'start') qzxyStartDevice(index);
    else if (action === 'stop') qzxyStopDevice(index);
    else if (action === 'refresh') qzxyRefreshDevice(index, false);
    else if (action === 'remove') {
      var device = qzxyFindDevice(index);
      if (!device || !confirm('移除「' + (device.deviceName || '这台设备') + '」？')) return;
      qzxyDevices.splice(index, 1);
      saveQzxyDevices();
      renderQzxyDevices();
    }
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
  $('#import-ocr-debug-copy-btn').addEventListener('click', copyOcrDebugData);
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
  $('#import-json').addEventListener('click', function () { $('#import-json-file').click(); });
  $('#import-json-file').addEventListener('change', function (e) {
    var f = e.target.files && e.target.files[0];
    if (f) importTimetableJsonFile(f);
    e.target.value = '';
  });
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
/* OCR 识别库加载（v2.5.5）：主库和 Worker 内置在 assets/ 本地优先，
   失败再回退 Fastly jsDelivr、unpkg；Core 和语言包走镜像重试。
   起因：手机上 cdn.jsdelivr.net 主脚本直接加载失败，整条识别链就断了。 */
var TESS_RUNTIME_SOURCES = [
  {
    script: 'assets/tesseract.min.js?v=2.7.0',
    workerPath: 'assets/tesseract-worker.min.js?v=2.7.0'
  },
  {
    script: 'https://fastly.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js',
    workerPath: 'https://fastly.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js'
  },
  {
    script: 'https://unpkg.com/tesseract.js@5.1.1/dist/tesseract.min.js',
    workerPath: 'https://unpkg.com/tesseract.js@5.1.1/dist/worker.min.js'
  }
];
var TESS_CORE_SOURCES = [
  'https://fastly.jsdelivr.net/npm/tesseract.js-core@5.1.0',
  'https://unpkg.com/tesseract.js-core@5.1.0',
  'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.0'
];
var TESS_LANG_PATH = 'https://tessdata.projectnaptha.com/4.0.0';
var activeTessRuntime = null;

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
function loadTesseractRuntime() {
  if (typeof Tesseract !== 'undefined' && Tesseract.recognize && activeTessRuntime) {
    return Promise.resolve(activeTessRuntime);
  }
  var index = 0;
  function attempt() {
    if (index >= TESS_RUNTIME_SOURCES.length) throw new Error('识别库所有线路都加载失败');
    var runtime = TESS_RUNTIME_SOURCES[index++];
    return loadScript(runtime.script).then(function () {
      if (typeof Tesseract === 'undefined' || !Tesseract.recognize) throw new Error('识别库初始化失败');
      activeTessRuntime = runtime;
      return runtime;
    }).catch(function (e) {
      if (index >= TESS_RUNTIME_SOURCES.length) throw e;
      return attempt();
    });
  }
  return Promise.resolve().then(attempt);
}
function recognizeWithTesseract(dataUrl, status) {
  return loadTesseractRuntime().then(function (runtime) {
    var coreIndex = 0;
    function recognizeAttempt() {
      if (coreIndex >= TESS_CORE_SOURCES.length) throw new Error('识别引擎下载失败，请换手机流量重试');
      var corePath = TESS_CORE_SOURCES[coreIndex++];
      status.textContent = '正在加载识别引擎' + (coreIndex > 1 ? '（备用线路 ' + coreIndex + '）' : '') + '…';
      return Tesseract.recognize(dataUrl, 'chi_sim+eng', {
        workerPath: runtime.workerPath,
        corePath: corePath,
        langPath: TESS_LANG_PATH,
        logger: function (m) {
          if (m.status === 'recognizing text') status.textContent = '正在识别… ' + Math.round((m.progress || 0) * 100) + '%';
          else if (m.status) status.textContent = '正在加载识别库… ' + m.status;
        }
      }).catch(function () {
        if (coreIndex >= TESS_CORE_SOURCES.length) throw new Error('识别引擎所有线路都加载失败');
        return recognizeAttempt();
      });
    }
    return recognizeAttempt();
  });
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
/* 图片预处理（v2.5.1 小图放大；v2.5.6 改为一律放大到约 1800px 宽）：
   浏览器里的 Tesseract WASM 核心在 ~1000px 宽的图上中文切分会崩
   （2026-12-08 实测：993px 宽识别出 11 门全是乱码，1489px 宽 18 门基本全对；
   同一张图在 Node 里 993px 却正常，是浏览器核心的毛病）。微信转发压缩过的
   课表图普遍只有 ~1000px，必须放大再识别。坐标由 rescaleOcrBoxes 除回去。
   （0.7x 实测 165 个词、大量符号碎片，只出 4 门；同一张图放大 2 倍再识别
   能回到 17 门）。先用 canvas 放大 2 倍再识别，大图不动。返回 { dataUrl,
   scale }，scale 是放大倍数（识别完要把 bbox 坐标除回去，见
   rescaleOcrBoxes）。失败时返回原图（scale=1），绝不抛错。 */
function prepareOcrImage(dataUrl) {
  return new Promise(function (resolve) {
    try {
      var img = new Image();
      img.onload = function () {
        try {
          var nw = img.naturalWidth || img.width, nh = img.naturalHeight || img.height;
          if (!nw || !nh) return resolve({ dataUrl: dataUrl, scale: 1 });
          var scale = Math.min(3, 1800 / nw);
          if (scale <= 1.05) return resolve({ dataUrl: dataUrl, scale: 1 });
          var cv = document.createElement('canvas');
          cv.width = Math.round(nw * scale); cv.height = Math.round(nh * scale);
          var ctx = cv.getContext('2d');
          if (!ctx) return resolve({ dataUrl: dataUrl, scale: 1 });
          ctx.drawImage(img, 0, 0, cv.width, cv.height);
          resolve({ dataUrl: cv.toDataURL('image/jpeg', 0.92), scale: scale });
        } catch (e) { resolve({ dataUrl: dataUrl, scale: 1 }); }
      };
      img.onerror = function () { resolve({ dataUrl: dataUrl, scale: 1 }); };
      img.src = dataUrl;
    } catch (e) { resolve({ dataUrl: dataUrl, scale: 1 }); }
  });
}
/* 把放大后识别的 bbox 坐标除回原图尺寸（v2.5.1）。注意 Tesseract 返回的
   data.words 与 data.lines[].words 共享同一批 bbox 对象（浅拷贝），同一
   个 bbox 只除一次，否则会除两遍。 */
function rescaleOcrBoxes(data, scale) {
  if (!data || !scale || scale === 1) return;
  var seen = [];
  function rescaleBox(b) {
    if (!b || typeof b.x0 !== 'number') return;
    if (seen.indexOf(b) >= 0) return;
    seen.push(b);
    b.x0 /= scale; b.x1 /= scale; b.y0 /= scale; b.y1 /= scale;
  }
  function rescaleWord(w) {
    if (!w) return;
    rescaleBox(w.bbox);
    (w.symbols || []).forEach(function (s) { rescaleBox(s.bbox); });
  }
  (data.words || []).forEach(rescaleWord);
  (data.lines || []).forEach(function (ln) {
    rescaleBox(ln.bbox);
    (ln.words || []).forEach(rescaleWord);
  });
}
function handleImageFile(file) {
  var status = $('#import-image-status');
  var preview = $('#import-image-preview');
  var rawBox = $('#import-ocr-raw');
  var rawText = $('#import-ocr-text');
  var debugBtn = $('#import-ocr-debug-export');
  var debugCopy = $('#import-ocr-debug-copy');
  var debugJson = $('#import-ocr-debug-json');
  status.className = 'status-line';
  status.textContent = '正在加载识别库…';
  rawBox.hidden = true;
  rawText.textContent = '';
  debugBtn.hidden = true;
  debugCopy.hidden = true;
  debugJson.value = '';
  lastOcrDebugData = null;
  var reader = new FileReader();
  reader.onload = function () {
    importImageDataUrl = reader.result;
    preview.innerHTML = '<img class="img-preview" src="' + importImageDataUrl + '" alt="课表图片">';
    /* 表格线检测与文字识别并行跑：像素网格不依赖 OCR 文字，任一失败都不影响另一路。
       小图先放大再识别（prepareOcrImage），网格始终按原图尺寸算，识别完把
       bbox 坐标除回原图尺寸，两路坐标才对得上。 */
    var gridPromise = detectOcrGridFromDataUrl(importImageDataUrl);
    var ocrPrepPromise = prepareOcrImage(importImageDataUrl);
    var ocrScale = 1;
    ocrPrepPromise.then(function (prep) {
      status.textContent = '正在识别图片（第一次要下载中文语言包，请连 Wi-Fi）…';
      ocrScale = prep.scale || 1;
      return recognizeWithTesseract(prep.dataUrl, status);
    }).then(function (res) {
      var data = res.data || {};
      if (ocrScale !== 1) rescaleOcrBoxes(data, ocrScale);
      return gridPromise.then(function (grid) {
      if (grid) data.grid = grid;
      rawText.textContent = data.text || '';
      rawBox.hidden = false;
      lastOcrDebugData = buildOcrDebugData(data, file);
      debugBtn.hidden = false;
      var parsed = parseOcrResult(data);
      lastOcrDebugData = buildOcrDebugData(data, file, parsed);
      var diag = '（表头认出 ' + (parsed.colCount || 0) + '/7 · 行认出 ' + (parsed.rowCount || 0) + '/5）';
      // v2.5.3：纠错层（词典加载是异步的，失败时直接用未纠正的结果，不卡住导入）。
      // v2.5.6：把 OCR 原文传进去认表头班名；没认出来的格子可能被按位置救援回来。
      applyOcrCorrection(parsed, data.text || '').then(function (result) {
        var leftUnparsed = result.unparsed || parsed.unparsed;
        result.courses.forEach(function (c) { importRows.push(c); });
        renderReviewList();
        renderUnparsed(leftUnparsed);
        if (!result.courses.length) {
          status.className = 'status-line err';
          status.textContent = '没从图片里认出课程。图片可能太糊、太暗或不是课程总览表。请对着上面这张图，用「手动输入」一门一门填。' + diag;
        } else {
          status.textContent = '识别出 ' + result.courses.length + ' 门课（识别一定会错，请在下面逐项核对）' +
            (leftUnparsed.length ? '，' + leftUnparsed.length + ' 处没认出来' : '') +
            (result.corrections.length ? '，已自动纠正 ' + result.corrections.length + ' 处名字/老师/教室/周次，请核对' : '') + ' ' + diag;
        }
      });
      });
    }).catch(function (e) {
      status.className = 'status-line err';
      status.textContent = '识别失败：' + (e && e.message ? e.message : '未知错误') + '。下一步：①连 Wi-Fi 后换一张更清晰的课表截图重试；②还不行就切到「手动输入」一门一门填，填完保存一样能用。';
    });
  };
  reader.onerror = function () {
    status.className = 'status-line err';
    status.textContent = '读图片失败，请换一张图再试。';
  };
  reader.readAsDataURL(file);
}

/* ---------- 图片导入纠错：加载参考词典（v2.5.3） ----------
   词典 = 仓库里全部班级的课表（data/classes.json 列出的文件）＋ 内置常见课名。
   只在图片导入时用；加载失败（没网/文件不存在）时退回只有常见课名的词典，
   Tier 1 照常跑，Tier 2（位置兜底）因没有已知班级而不触发。结果缓存，
   同一次打开只拉一次。 */
var correctionDictCache = null;
function normClassNameForMatch(name) {
  return String(name || '').replace(/\s+/g, '').replace(/[（(]本科[）)]/g, '').replace(/[（(]专科[）)]/g, '');
}
function loadCorrectionDict() {
  if (correctionDictCache) return Promise.resolve(correctionDictCache);
  var classes = (typeof CLASSES !== 'undefined' && CLASSES && CLASSES.length) ? CLASSES.slice() : null;
  var classesPromise = classes ? Promise.resolve(classes) : fetch('data/classes.json', { cache: 'no-store' })
    .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
    .then(function (data) { return (data && data.classes) || []; })
    .catch(function () { return []; });
  return classesPromise.then(function (list) {
    var jobs = (list || []).filter(function (c) { return c && c.file; }).map(function (c) {
      return fetch('data/' + c.file)
        .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
        .then(function (data) { return { classId: c.id, className: c.name || '', courses: (data && data.courses) || [] }; })
        .catch(function () { return null; });
    });
    return Promise.all(jobs);
  }).then(function (sources) {
    var dict = buildCorrectionDict(sources.filter(function (s) { return !!s; }));
    // 已知班级：优先用导入页填的班级名匹配仓库班级；没填时用当前已选的班；
    // 都没有就不触发 Tier 2（只跑 Tier 1 文本匹配）。
    var knownClassId = null;
    var typed = '';
    try { var input = document.getElementById('import-class-name'); if (input) typed = input.value.trim(); } catch (e) { /* 忽略 */ }
    if (typed) {
      var want = normClassNameForMatch(typed);
      (CLASSES || []).forEach(function (c) {
        if (normClassNameForMatch(c.name) === want) knownClassId = c.id;
      });
    }
    if (!knownClassId && typeof currentClassId !== 'undefined' && currentClassId) {
      var cur = findClass(currentClassId);
      if (cur && cur.kind === 'repo') knownClassId = currentClassId;
    }
    var repoClasses = sources.filter(function (x) { return !!x; })
      .map(function (x) { return { id: x.classId, name: x.className }; });
    correctionDictCache = { dict: dict, knownClassId: knownClassId, classes: repoClasses };
    return correctionDictCache;
  }).catch(function () {
    correctionDictCache = { dict: buildCorrectionDict([]), knownClassId: null, classes: [] };
    return correctionDictCache;
  });
}
function applyOcrCorrection(parsed, rawText) {
  var fallback = { courses: parsed.courses, corrections: [], unparsed: parsed.unparsed || [] };
  try {
    return loadCorrectionDict().then(function (info) {
      try {
        // 已知班级来源：导入页填的班名 > 当前已选的班 > OCR 表头班名（v2.5.6）
        // > 位置共识反推（v2.5.7，表头认碎时的兜底）
        var knownClassId = info.knownClassId || detectKnownClassFromText(rawText, info.classes);
        var result = correctOcrCourses(parsed.courses, parsed.rawCells || {}, info.dict, { knownClassId: knownClassId });
        if (!knownClassId) {
          var inferred = inferKnownClassFromCourses(result.courses, info.dict);
          if (inferred) {
            knownClassId = inferred;
            result = correctOcrCourses(parsed.courses, parsed.rawCells || {}, info.dict, { knownClassId: knownClassId });
          }
        }
        var rescued = rescueUnparsedCourses(result.courses, parsed.unparsed || [], info.dict, knownClassId);
        result.courses = rescued.courses;
        result.unparsed = rescued.unparsed;
        if (rescued.rescued) {
          result.corrections = result.corrections.concat(
            Array.from({ length: rescued.rescued }, function () { return { tier: 2, fields: ['rescued'] }; }));
        }
        return result;
      } catch (e) { return fallback; }
    }).catch(function () { return fallback; });
  } catch (e) { return Promise.resolve(fallback); }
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
    appVersion: '2.7.0',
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
    grid: data.grid || null,
    words: Array.isArray(data.words) ? data.words : [],
    lines: Array.isArray(data.lines) ? data.lines : []
  };
}
function exportOcrDebugData() {
  if (!lastOcrDebugData) {
    alert('还没有可导出的识别数据，请先选一张课表图片并等待识别完成。');
    return;
  }
  var jsonText = JSON.stringify(lastOcrDebugData, null, 2);
  var debugCopy = $('#import-ocr-debug-copy');
  var debugJson = $('#import-ocr-debug-json');
  if (debugJson) debugJson.value = jsonText;
  if (debugCopy) debugCopy.hidden = false;
  var blob = new Blob([jsonText], { type: 'application/json' });
  var a = document.createElement('a');
  var stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  a.href = URL.createObjectURL(blob);
  a.download = 'luoshitong-ocr-debug-' + stamp + '.json';
  a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
}
function copyOcrDebugData() {
  var box = $('#import-ocr-debug-json');
  if (!box || !box.value) { alert('还没有可复制的识别数据'); return; }
  var done = function () {
    var btn = $('#import-ocr-debug-copy-btn');
    if (btn) btn.textContent = '已复制 JSON';
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(box.value).then(done).catch(function () {
      box.focus(); box.select();
      if (document.execCommand) document.execCommand('copy');
      done();
    });
  } else {
    box.focus(); box.select();
    if (document.execCommand) document.execCommand('copy');
    done();
  }
}

/* 表格线检测（v2.5.1）：直接从图片像素找课表网格，不再只靠表头文字定列。
   表头文字在不同分辨率下认法不稳定——0.7x/2.0x 下“星期”一个都认不出（列
   检测直接返回空、0 门）；1.5x 下周三~周日全认出，v2.5.0 的空缝路径因“恰好
   3 个直接表头”的门禁没触发，回退等距拟合又把周一推错 100px 以上（周二的课
   跑到周一）。而表格线是印出来的、随分辨率等比缩放：按列/行投影找暗像素占
   比高的竖线/横线，再按格宽去掉左侧的窄标签列（一..五）和顶部的窄标题行
   （标题/院系/星期行），剩下 7 列 × 5 行就是课表。
   输入 gray 为行主序灰度数组（0 黑 ~ 255 白），返回 { vBounds:[8],
   hBounds:[6], headerCy } 或 null（找不到就回退文字路径）。阈值和格宽判断
   都用相对比例，不用绝对像素，所以同一张图在 0.7x~2.0x 下都能用。 */
function detectTableGrid(gray, w, h) {
  if (!gray || !w || !h || gray.length < w * h) return null;
  var DARK = 110;
  var colDark = [], rowDark = [], x, y;
  for (x = 0; x < w; x++) colDark.push(0);
  for (y = 0; y < h; y++) rowDark.push(0);
  for (y = 0; y < h; y++) {
    var rowBase = y * w;
    for (x = 0; x < w; x++) {
      if (gray[rowBase + x] < DARK) { colDark[x]++; rowDark[y]++; }
    }
  }
  function findLines(frac, len, thr) {
    var lines = [], start = -1, k;
    for (k = 0; k < len; k++) {
      if (frac[k] > thr) { if (start < 0) start = k; }
      else if (start >= 0) { lines.push((start + k - 1) / 2); start = -1; }
    }
    if (start >= 0) lines.push((start + len - 1) / 2);
    // 合并相距 <=3px 的线（同一条粗线被噪点劈成两段时）
    var merged = [];
    lines.forEach(function (v) {
      var last = merged.length ? merged[merged.length - 1] : null;
      if (last != null && v - last <= 3) merged[merged.length - 1] = (last + v) / 2;
      else merged.push(v);
    });
    return merged;
  }
  function cellsFromLines(lines) {
    // lines -> 相邻线之间的格宽；从左/上起去掉窄格（标签列/标题行），
    // 窄的定义：小于其余格中位宽的一半。
    var widths = [], k;
    for (k = 0; k + 1 < lines.length; k++) widths.push(lines[k + 1] - lines[k]);
    var drop = 0;
    while (drop < widths.length) {
      var rest = widths.slice(drop + 1);
      if (!rest.length) break;
      var sorted = rest.slice().sort(function (a, b) { return a - b; });
      var med = sorted[Math.floor(sorted.length / 2)];
      if (widths[drop] < med * 0.5) drop++;
      else break;
    }
    return { bounds: lines.slice(drop), widths: widths.slice(drop) };
  }
  function tryThreshold(thr) {
    var colFrac = [], rowFrac = [], k;
    for (k = 0; k < w; k++) colFrac.push(colDark[k] / h);
    for (k = 0; k < h; k++) rowFrac.push(rowDark[k] / w);
    var vLines = findLines(colFrac, w, thr);
    var hLines = findLines(rowFrac, h, thr);
    if (vLines.length < 8 || hLines.length < 6) return null;
    var v = cellsFromLines(vLines);
    var hz = cellsFromLines(hLines);
    if (v.bounds.length !== 8 || hz.bounds.length !== 6) return null;
    // 校验：格宽/格高别太离谱（最宽不超过最窄的 4 倍，防标题文字误成线）
    var vw = v.widths.slice().sort(function (a, b) { return a - b; });
    var hw = hz.widths.slice().sort(function (a, b) { return a - b; });
    if (vw[0] <= 0 || vw[vw.length - 1] / vw[0] > 4) return null;
    if (hw[0] <= 0 || hw[hw.length - 1] / hw[0] > 4) return null;
    // headerCy：被去掉的最后一个标题格（星期行）的中心
    var headerCy = hz.bounds[0];
    var droppedH = hLines.slice(0, hLines.length - hz.bounds.length);
    if (droppedH.length >= 1) headerCy = (droppedH[droppedH.length - 1] + hz.bounds[0]) / 2;
    return { vBounds: v.bounds, hBounds: hz.bounds, headerCy: headerCy };
  }
  return tryThreshold(0.45) || tryThreshold(0.30) || null;
}
/* 把表格线检测出的边界换算成解析器用的列/行：vBounds 8 个点定 7 列，
   hBounds 6 个点定 5 行；headerCy 是星期行中心（供行检测与分组排除标题用）。 */
function gridToColsRows(grid) {
  if (!grid || !grid.vBounds || !grid.hBounds) return null;
  if (grid.vBounds.length !== 8 || grid.hBounds.length !== 6) return null;
  var cols = [], rows = [], i;
  var rowHeights = [];
  for (i = 0; i < 5; i++) rowHeights.push(grid.hBounds[i + 1] - grid.hBounds[i]);
  rowHeights.sort(function (a, b) { return a - b; });
  var rowH = rowHeights[Math.floor(rowHeights.length / 2)];
  var headerCy = (typeof grid.headerCy === 'number') ? grid.headerCy : grid.hBounds[0] - rowH * 0.15;
  for (i = 0; i < 7; i++) {
    var x0 = grid.vBounds[i], x1 = grid.vBounds[i + 1];
    cols.push({ weekday: i + 1, x0: x0, x1: x1, cx: (x0 + x1) / 2, cy: headerCy, w: Math.max(x1 - x0, 1), direct: true });
  }
  for (i = 0; i < 5; i++) {
    rows.push({ slot: i + 1, cy: (grid.hBounds[i] + grid.hBounds[i + 1]) / 2 });
  }
  return { cols: cols, rows: rows };
}
/* 从图片 dataURL 检测表格线（v2.5.1）：把图画到 canvas（最长边 ≤1400px 以控
   计算量），读灰度像素跑 detectTableGrid，再把边界按原图尺寸缩放回去。
   任何一步失败都返回 null（调用方回退文字路径），绝不抛错。 */
function detectOcrGridFromDataUrl(dataUrl) {
  return new Promise(function (resolve) {
    try {
      var img = new Image();
      img.onload = function () {
        try {
          var nw = img.naturalWidth || img.width, nh = img.naturalHeight || img.height;
          if (!nw || !nh) return resolve(null);
          var scale = Math.min(1, 1400 / Math.max(nw, nh));
          var cw = Math.max(1, Math.round(nw * scale)), ch = Math.max(1, Math.round(nh * scale));
          var cv = document.createElement('canvas');
          cv.width = cw; cv.height = ch;
          var ctx = cv.getContext('2d');
          if (!ctx) return resolve(null);
          ctx.drawImage(img, 0, 0, cw, ch);
          var px = ctx.getImageData(0, 0, cw, ch).data;
          var gray = new Uint8Array(cw * ch), k;
          for (k = 0; k < cw * ch; k++) {
            gray[k] = Math.round((px[k * 4] * 299 + px[k * 4 + 1] * 587 + px[k * 4 + 2] * 114) / 1000);
          }
          var grid = detectTableGrid(gray, cw, ch);
          if (!grid) return resolve(null);
          var back = 1 / scale;
          resolve({
            vBounds: grid.vBounds.map(function (v) { return v * back; }),
            hBounds: grid.hBounds.map(function (v) { return v * back; }),
            headerCy: grid.headerCy * back
          });
        } catch (e) { resolve(null); }
      };
      img.onerror = function () { resolve(null); };
      img.src = dataUrl;
    } catch (e) { resolve(null); }
  });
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
  if (!words.length) return { courses: courses, unparsed: unparsed, colCount: 0, rowCount: 0, rawCells: {} };
  var cols, rows;
  /* v2.5.1：有表格线检测结果时优先用它定列/行（像素网格不随 OCR 文字质量
     漂移）；没有或无效时回退原来的文字路径。 */
  var gridColsRows = (data.grid && data.grid.vBounds) ? gridToColsRows(data.grid) : null;
  if (gridColsRows) {
    cols = gridColsRows.cols;
    rows = gridColsRows.rows;
  } else {
    cols = detectOcrColumns(words);
    cols = calibrateOcrColumns(words, data.lines, cols); // v2.4.6：正文词 cx 聚类＋漂移拟合校准列位置
    rows = detectOcrRows(words, cols, data.lines);
  }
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
        // 像课程格但没解析出来的（名字认碎等）：在正确位置放一行“待确认课程”占位，
        // 带上能抠出的周次/教室，用户改个名字就行；已知班级时纠错层会按位置填好（v2.5.8）。
        var cellText = cells[key];
        var nameCjk = (cellText.match(/[\u4e00-\u9fa5]/g) || [])
          .filter(function (ch) { return '周节单双本'.indexOf(ch) < 0; }).length;
        var pw = extractOcrWeeks(cellText);
        var roomM = cellText.replace(/\s+/g, '').match(/[A-Za-z]\d-\d{3}|M\d{3}/);
        if (nameCjk >= 4 || (nameCjk >= 2 && ((pw && pw.length) || roomM))) {
          courses.push(makeImportRow({
            name: '待确认课程', teacher: '', room: roomM ? roomM[0].toUpperCase() : '',
            weekday: +parts[0], slot: +parts[1],
            weeksText: pw && pw.length ? weeksLabelOf(pw) : ''
          }));
        } else {
          unparsed.push({ weekday: +parts[0], row: +parts[1], text: cellText.replace(/\n/g, ' / ') });
        }
      }
    });
    /* 同一门课在一周内可能重复出现，OCR 往往只在其中一格认出了老师。
       只在课程名完全一致时共享，避免把相邻格老师横向污染过去。 */
    function teacherCourseKey(s) {
      return String(s || '').replace(/\s+/g, '').replace(/[（(].*$/, '').replace(/[|“”"'、，,。:：;；]/g, '');
    }
    function teacherCoursesAlike(a, b) {
      a = teacherCourseKey(a); b = teacherCourseKey(b);
      if (!a || !b) return false;
      if (a === b) return true;
      if (a.indexOf(b) >= 0 || b.indexOf(a) >= 0) return Math.min(a.length, b.length) >= 4;
      if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 5) return false;
      var p = 0;
      while (p < a.length && p < b.length && a.charAt(p) === b.charAt(p)) p++;
      var sa = p, sb = p;
      if (a.length > b.length) sa++;
      else if (b.length > a.length) sb++;
      else { sa++; sb++; }
      return a.slice(sa) === b.slice(sb);
    }
    var teacherByName = {};
    courses.forEach(function (c) {
      var key = teacherCourseKey(c.name);
      if (key && c.teacher && !/^待确认/.test(key) && !teacherByName[key]) teacherByName[key] = c.teacher;
    });
    courses.forEach(function (c) {
      var key = teacherCourseKey(c.name);
      if (c.teacher) return;
      Object.keys(teacherByName).some(function (other) {
        if (teacherCoursesAlike(key, other)) { c.teacher = teacherByName[other]; return true; }
        return false;
      });
    });
  }
  return { courses: courses, unparsed: unparsed, colCount: cols.length, rowCount: rows.length, rawCells: cells || {} };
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

  /* v2.5.0：真实课表列宽不一定相等（周六、周日可能只有前五列的一半宽）。
     先按真实行锚点把正文词分到 5 行，再统计每行词块之间的竖向空隙。跨行反复出现、
     且前后词块较宽的“空缝”就是列边界；已直接认出的连续表头用相邻中心中点补边界。
     这比“列中心等差”和“按表头间距外推”更接近真实表格。 */
  function calibrateByBodyGaps() {
    var bodyRows = detectOcrRowsByLineAnchors(lines, cols);
    if (!bodyRows || bodyRows.length < 4) return null;
    var direct = cols.filter(function (c) { return c.direct; }).sort(function (a, b) { return a.weekday - b.weekday; });
    /* 这条路径专治真实照片里的“只剩五六日能认、末两列明显更窄”。若四个以上表头
       可认，说明表头和正文足够规则，继续走下面的等距/聚类旧路径，避免把模拟几何
       或普通截图误切成不等宽列。 */
    if (direct.length !== 3 || direct[0].weekday !== 5 ||
      direct[1].weekday !== 6 || direct[2].weekday !== 7) return null;
    var directGap1 = direct[1].cx - direct[0].cx;
    var directGap2 = direct[2].cx - direct[1].cx;
    if (!(directGap1 > 0 && directGap2 > directGap1 * 0.5 && directGap2 < directGap1 * 0.88)) return null;
    var boundaries = [null, null, null, null, null, null, null, null];
    var known = {};
    for (var di = 1; di < direct.length; di++) {
      if (direct[di].weekday - direct[di - 1].weekday !== 1) continue;
      var bi = Math.min(6, direct[di - 1].weekday);
      boundaries[bi] = (direct[di - 1].cx + direct[di].cx) / 2;
      known[bi] = true;
    }
    var lastDirect = direct[direct.length - 1];
    if (lastDirect.weekday === 7) {
      var prevDirect = null;
      for (di = direct.length - 2; di >= 0; di--) {
        if (direct[di].weekday === 6) { prevDirect = direct[di]; break; }
      }
      if (prevDirect) {
        boundaries[7] = lastDirect.cx + (lastDirect.cx - prevDirect.cx) / 2;
        known[7] = true;
      }
    }
    var knownBefore = 7;
    Object.keys(known).forEach(function (k) { knownBefore = Math.min(knownBefore, +k); });
    if (knownBefore > 6) return null;

    var rowTol = 0;
    for (var ri = 1; ri < bodyRows.length; ri++) {
      rowTol += Math.abs(bodyRows[ri].cy - bodyRows[ri - 1].cy);
    }
    rowTol = bodyRows.length > 1 ? rowTol / (bodyRows.length - 1) * 0.62 : 60;
    var minBodyX = 1e9, gapItems = [];
    bodyRows.forEach(function (row, rowIndex) {
      var intervals = [];
      ws.forEach(function (w) {
        var b = w.bbox || { x0: 0, x1: 0, y0: 0, y1: 0 };
        var cy = (b.y0 + b.y1) / 2;
        if (cy <= headerCy + 10 || Math.abs(cy - row.cy) > rowTol) return;
        if (!(b.x1 > b.x0)) return;
        minBodyX = Math.min(minBodyX, b.x0);
        intervals.push({ x0: b.x0, x1: b.x1 });
      });
      intervals.sort(function (a, b) { return a.x0 - b.x0; });
      var merged = [];
      intervals.forEach(function (it) {
        var last = merged[merged.length - 1];
        if (last && it.x0 <= last.x1 + 1) last.x1 = Math.max(last.x1, it.x1);
        else merged.push({ x0: it.x0, x1: it.x1 });
      });
      for (var mi = 1; mi < merged.length; mi++) {
        var gap = merged[mi].x0 - merged[mi - 1].x1;
        if (gap >= 4) gapItems.push({ x: (merged[mi - 1].x1 + merged[mi].x0) / 2, gap: gap, row: rowIndex });
      }
    });
    if (!gapItems.length || minBodyX > 1e8) return null;
    boundaries[0] = Math.max(0, minBodyX - Math.max(2, headerStep * 0.03));

    gapItems.sort(function (a, b) { return a.x - b.x; });
    var gapClusters = [];
    gapItems.forEach(function (g) {
      var c = null;
      for (var ci = gapClusters.length - 1; ci >= 0; ci--) {
        if (Math.abs(gapClusters[ci].x - g.x) <= 16) { c = gapClusters[ci]; break; }
        if (gapClusters[ci].x < g.x - 16) break;
      }
      if (!c) { c = { x: g.x, vals: [] }; gapClusters.push(c); }
      c.vals.push(g);
      c.x = c.vals.reduce(function (sum, v) { return sum + v.x; }, 0) / c.vals.length;
    });
    gapClusters.forEach(function (c) {
      var rowsUsed = {};
      c.gapSum = 0;
      c.vals.forEach(function (v) { rowsUsed[v.row] = true; c.gapSum += Math.min(v.gap, 30); });
      c.rowCount = Object.keys(rowsUsed).length;
      c.score = c.rowCount * 100 + Math.min(c.gapSum, 60);
    });

    var firstKnownX = boundaries[knownBefore];
    var needLeft = knownBefore - 1;
    var pool = gapClusters.filter(function (c) {
      return c.x > boundaries[0] + headerStep * 0.25 && c.x < firstKnownX - headerStep * 0.2;
    }).sort(function (a, b) { return b.score - a.score; });
    if (pool.length < needLeft) return null;
    var selected = pool.slice(0, needLeft).sort(function (a, b) { return a.x - b.x; });
    for (var si = 0; si < selected.length; si++) boundaries[si + 1] = selected[si].x;
    if (!boundaries[7]) {
      var maxBodyX = 0;
      ws.forEach(function (w) {
        var b = w.bbox || { x0: 0, x1: 0, y0: 0, y1: 0 };
        if ((b.y0 + b.y1) / 2 > headerCy + 10) maxBodyX = Math.max(maxBodyX, b.x1);
      });
      boundaries[7] = Math.max(maxBodyX, boundaries[6] + headerStep * 0.5);
    }
    for (var bi2 = 1; bi2 <= 7; bi2++) {
      if (!(boundaries[bi2] > boundaries[bi2 - 1] + 20)) return null;
    }
    var bodyCenters = [];
    for (var bi3 = 0; bi3 < 7; bi3++) bodyCenters.push((boundaries[bi3] + boundaries[bi3 + 1]) / 2);
    return cols.map(function (c) {
      var nc = {}, key;
      for (key in c) nc[key] = c[key];
      var half = (c.x1 - c.x0) / 2;
      nc.cx = bodyCenters[c.weekday - 1];
      nc.x0 = nc.cx - half;
      nc.x1 = nc.cx + half;
      return nc;
    });
  }
  var bodyCalibrated = calibrateByBodyGaps();
  if (bodyCalibrated) return bodyCalibrated;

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
    /* 表头行本身（v2.5.1）：Tesseract 常把“星期X”拆成“星期”+单字，单字
       （五/六/日）不匹配上面的整词正则，会漏进第一行格子当课程名（如 5-1 格
       认成“星期五”、4-1 格的老师认成“星期四”）。星期行中心上下各 1/4 行距
       内的词一律不要——正文第一行离星期行中心至少约半行距，不会误伤。 */
    if (Math.abs(cy - headerCy) <= rowGap * 0.25) return;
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
      var lineText = l.words.sort(function (a, b) { return a.x - b.x; }).map(function (w) { return w.text; }).join(' ');
      // Tesseract 常把中文人名和课程名拆成单字词。仅压缩同一视觉行里的汉字间空格，
      // 不跨行拼接，避免把课程名和下一行教师名粘在一起。
      return lineText.replace(/([\u4e00-\u9fa5])\s+(?=[\u4e00-\u9fa5])/g, '$1');
    }).join('\n');
  });
  return out;
}
function parseOcrCell(text, weekday, slotFromRow) {
  var lines = String(text || '').split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
  if (!lines.length || !weekday) return null;
  var joined = lines.join(' ');
  var compactAll = joined.replace(/\s+/g, '');
  /* 周次：先严格匹配，失败再放宽（数字与“周”之间允许夹一个杂字，如真实碎片
     “[5-19 本 周”）；但仍要求末尾是“周”，不会把“[5-6节]”误当周次。周次标
     签统一归一化成 “a-b周”，不带杂字。 */
  var weekScan = compactAll.replace(/([-~～])[|/]+(?=\d)/g, '$1').replace(/(\d)[|/]+(?=[-~～])/g, '$1');
  var wm = weekScan.match(/(\d+)[-~～](\d+).{0,2}周/);
  if (!wm && weekScan.indexOf('周') >= 0) {
    var ranges = [], rm;
    var rangeRe = /(\d+)[-~～](\d+)/g;
    while ((rm = rangeRe.exec(weekScan))) {
      var w1 = +rm[1], w2 = +rm[2];
      if (w1 < 1 || w2 > 30 || w1 >= w2) continue;
      var nearest = 999;
      for (var wi = 0; wi < weekScan.length; wi++) {
        if (weekScan.charAt(wi) === '周') nearest = Math.min(nearest, Math.abs(wi - rm.index));
      }
      var suffix = weekScan.slice(rangeRe.lastIndex, rangeRe.lastIndex + 4);
      ranges.push({ a: w1, b: w2, distance: nearest + (/节/.test(suffix) ? 100 : 0) });
    }
    ranges.sort(function (a, b) { return a.distance - b.distance; });
    if (ranges.length) wm = [String(ranges[0].a) + '-' + ranges[0].b + '周', String(ranges[0].a), String(ranges[0].b)];
  }
  if (!wm) {
    var tRange = weekScan.match(/[tT](\d+)[-~～](\d+)/);
    if (tRange && +tRange[1] >= 1 && +tRange[2] <= 30) wm = [tRange[0], tRange[1], tRange[2]];
  }
  var weeksLabel = '';
  if (wm) {
    weeksLabel = wm[1] + '-' + wm[2] + '周';
    var oddOcr = /单周/.test(compactAll) ||
      (/本/.test(compactAll) && new RegExp('[tT]' + wm[1] + '[-~～]' + wm[2]).test(compactAll));
    if (oddOcr) weeksLabel += '（单周）';
    else if (/双周/.test(compactAll)) weeksLabel += '（双周）';
  } else {
    var single = compactAll.match(/(\d+)周/);
    if (single) weeksLabel = single[0];
  }
  var slot = slotFromRow || 0;
  var sm = compactAll.match(/\[?(\d+)[-~～](\d+).{0,2}节/) || compactAll.match(/\[?(\d+)[-~～](\d+).{0,1}节/);
  var hasSlotPattern = !!sm;
  if (sm) {
    var first = +sm[1];
    slot = first === 1 ? 1 : first === 3 ? 2 : first === 5 ? 3 : first === 7 ? 4 : first === 9 ? 5 : slot;
  }
  var room = '';
  var roomPattern = /(?:[A-Za-z]-?\d+[0-9A-Za-z-]*|[A-Za-z]{2,4}-\d+[0-9A-Za-z-]*)/g;
  var roomMatches = (compactAll.match(roomPattern) || []).filter(function (v) {
    return v.indexOf('-') >= 0 || v.length >= 4;
  });
  roomMatches.sort(function (a, b) {
    var ah = a.indexOf('-') >= 0 ? 2 : 0, bh = b.indexOf('-') >= 0 ? 2 : 0;
    return (bh + Math.min(b.length, 12) / 20) - (ah + Math.min(a.length, 12) / 20);
  });
  if (roomMatches.length) {
    room = roomMatches[0].replace(/^I(?=[A-Z]\d)/, '');
    if (/^(?:ST0|S0)$/i.test(room)) room = '';
  }
  var clean = lines.filter(function (ln) { return !(ln.replace(/\s+/g, '').match(roomPattern) || []).length; }).map(function (ln) {
    /* 只清方括号段和裸写的周次/节次，别贪到前面的教师名。
       旧正则 /\[?[^\]]*周/ 会从行首一路吃到“周”，把同行的教师名也清掉
       （教师和周次在同一行是常态），导致解析出的课全没教师。
       末尾再清残留的孤括号（如被截断的 “[18-19周” 清完剩的 “[”）。
       周次/节次清理同样放宽一个杂字（如“5-19 本 周”），与上面匹配口径一致。 */
    return ln.replace(/\[[^\]]*\]/g, '').replace(/\d+\s*[-~～]\s*\d+\s*.?\s*周/g, '').replace(/\d+\s*[-~～]\s*\d+\s*.?\s*节/g, '').replace(/[（(]单周[）)]|[（(]双周[）)]|单周|双周/g, '').replace(/[\[\]]/g, '').replace(/^[|“”"'、，,。:：;；\s]+/, '').trim();
  }).filter(Boolean);
  /* 课程名：取第一行含连续 ≥4 个汉字的清理行（旧逻辑固定取 clean[0]，格子第一行
     是碎片时会把碎片当名）；没有则退回 clean[0]。 */
  var name = '';
  clean.forEach(function (ln) { if (!name && /[\u4e00-\u9fa5]{4,}/.test(ln)) name = ln; });
  if (!name) name = clean[0] || '';
  if (!name && room && slotFromRow) name = '待确认课程';
  var rawName = name;
  name = name.replace(/\s+/g, '').replace(/([\u4e00-\u9fa5])[A-Za-z0-9%()]+(?=[\u4e00-\u9fa5])/g, '$1')
    .replace(/^[^\u4e00-\u9fa5]+/, '').replace(/[|“”]+/g, '')
    .replace(/[周节]+\s*[）)]?\s*$/, '').trim();
  if (!/[\u4e00-\u9fa5]{2,}/.test(name)) {
    if ((room && slotFromRow) || /[A-Za-z]{3,}/.test(rawName)) name = '待确认课程';
    else return null;
  }
  var teacher = '';
  function cleanTeacherCandidate(candidate) {
    candidate = String(candidate || '').replace(/(?:基础部|教师|老师)$/g, '');
    if (name && candidate.charAt(0) === name.slice(-1)) candidate = candidate.slice(1);
    candidate = candidate.replace(/^[节周单双本]+/g, '');
    if (/(?:专业|学院|年级|班级|实训室|教研室)$/.test(candidate)) return '';
    return candidate;
  }
  if (clean.length > 1 && /^[\u4e00-\u9fa5]{2,4}$/.test(clean[1])) teacher = clean[1];
  if (!teacher) {
    /* 兜底（v2.4.5）：教师常和教室同行（如“张晓丽 K1-505”）被教室过滤整行清掉，
       或与周次粘在一行，clean[1] 拿不到。直接在 joined 里找周次括号前紧邻的
       2–4 字中文名。名字前须是非中文字符（行首或空格），否则 {2,4} 贪婪匹配会从
       课程名尾部多吞一个字（如把“基础张晓丽”当成教师）；取到的名若是课程名本身
       或其子串则不要。周次匹配口径与上面一致（放宽一个杂字）。 */
    var tm = joined.match(/(?:^|[^\u4e00-\u9fa5])([\u4e00-\u9fa5]{2,4})\s*[\[\(]?\s*\d+\s*[-~～]\s*\d+\s*.?\s*周/);
    if (!tm && !wm) tm = joined.match(/(?:^|[^\u4e00-\u9fa5])([\u4e00-\u9fa5]{2,4})\s*[\[\(]?\s*\d+\s*[-~～]\s*\d+/);
    var tmClean = tm ? cleanTeacherCandidate(tm[1]) : '';
    if (tmClean && tmClean !== name && name.indexOf(tmClean) < 0) teacher = tmClean;
  }
  if (!teacher) {
    /* 周次碎片被拆成 “[5-|19周” 时，散落空格会挡住上面的正则。改在去空白的
       文本里找紧邻任一数字区间的最后一个中文片段，并去掉常见的部门后缀。 */
    if (wm) {
      var teacherScan = weekScan.replace(/([\u4e00-\u9fa5])[\]\[|/【】]+(?=[\u4e00-\u9fa5])/g, '$1');
      var weekNeedle = String(wm[1]) + '-' + String(wm[2]);
      var weekAt = teacherScan.indexOf(weekNeedle);
      if (weekAt >= 0) {
        var beforeWeek = teacherScan.slice(Math.max(0, weekAt - 36), weekAt);
        var beforeRuns = beforeWeek.match(/[\u4e00-\u9fa5]{2,8}/g) || [];
        var afterWeekNoise = (beforeWeek.split(/[周节]/).pop() || '')
          .replace(/^[^\u4e00-\u9fa5]+|[^\u4e00-\u9fa5]+$/g, '');
        if (/^[\u4e00-\u9fa5]{2,8}$/.test(afterWeekNoise)) beforeRuns.push(afterWeekNoise);
        for (var ti = beforeRuns.length - 1; ti >= 0; ti--) {
          var candidate = cleanTeacherCandidate(beforeRuns[ti]);
          if (candidate.length < 2 || candidate.length > 4) continue;
          if (candidate !== name && name.indexOf(candidate) < 0) { teacher = candidate; break; }
        }
      }
    }
  }
  if (!name) return null;
  if (!weeksLabel) {
    /* 部分行晋升（v2.4.6）：有课程名模样（连续 ≥4 汉字）且有节次模式或教室，但
       周次实在取不到时，不再丢进没认出来的行，而是作为核对行返回、周次留空待
       用户填（核对列表里该行会标周次未填，保存时自动跳过未填周次的行，与“加一
       行空白”的空周次行同一套处理）。纯符号碎片（汉字不足 4 个连续）仍进没认
       出来的行。
       晋升名字回退（v2.5.1）：课程名被 OCR 拆到两行时（如“人法”+“道德与”），
       单行都没有连续 4 个汉字，名字门槛会把整格丢进没认出来的行。改在 clean
       各行拼接后的文本里找最长的连续汉字串（≥4 字）做名字——名字仍可能带错
       字，但课不会丢，核对时用户一眼就能改。 */
    var promoteName = name;
    if (!/[\u4e00-\u9fa5]{4,}/.test(promoteName)) {
      var joinedClean = clean.join('').replace(/\s+/g, '');
      var nameRuns = joinedClean.match(/[\u4e00-\u9fa5]{4,}/g) || [];
      if (nameRuns.length) {
        nameRuns.sort(function (a, b) { return b.length - a.length; });
        promoteName = nameRuns[0];
      }
    }
    if (/[\u4e00-\u9fa5]{4,}/.test(promoteName) && (hasSlotPattern || room) && slot) {
      return makeImportRow({ name: promoteName, teacher: teacher, room: room, weekday: weekday, slot: slot, weeksText: '' });
    }
    return null;
  }
  if (!slot) return null;
  return makeImportRow({ name: name, teacher: teacher, room: room, weekday: weekday, slot: slot, weeksText: weeksLabel });
}

/* ---------- 图片导入纠错层（v2.5.3） ----------
   Tesseract 认中文课表常把字认劈、认错（“信息技术”→“信息爽技术”、
   “聂艳芳”→“么艳芳”），只调解析参数到不了 98%。纠错层跑在 parseOcrResult
   之后、核对列表之前，用“已知课程/老师名单”把 OCR 文本模糊匹配回正确值。
   两档：
   Tier 1 —— 纯文本多信号模糊匹配（未知班级也可用）：课程名相似度 +
     老师片段 + 教室代码 + 周次重合度加权打分，超过阈值且与第二名拉开差距
     才认领；仓库词条优先，仓库没有接近的才看内置常见课名（只纠名字）。
   Tier 2 —— 位置兜底（仅已知班级）：Tier 1 没认领、且该（星期，时段）在
     已知班级的课表里恰好只有一门非晚自习课时，整门照抄。被 OCR 彻底打碎
     的格子（如 5-1 职业生涯规划、6-2 共同体）靠这档救回来。
   晚自习永不进纠错词典（图片里没有晚自习格；3-5 位置同时有国安和晚自习，
   不能把国安纠成晚自习）。只动图片导入，不动 Excel/手动导入，不动任何
   localStorage 键。 */
function commonCourseNames() {
  return [
    '大学英语', '大学语文', '高等数学', '线性代数', '概率论与数理统计',
    '大学物理', '大学化学', '思想道德与法治', '中国近现代史纲要',
    '马克思主义基本原理', '毛泽东思想和中国特色社会主义理论体系概论',
    '习近平新时代中国特色社会主义思想概论', '形势与政策', '军事理论',
    '体育', '大学生心理健康教育', '大学生职业生涯发展与规划',
    '国家安全教育', '信息技术', '计算机应用基础', '计算机基础',
    '管理学基础', '管理学', '经济学', '会计学基础', '市场营销学',
    '电子商务基础', '电子商务概论', '网络营销', '跨境电商实务',
    '中华民族共同体概论', '劳动教育', '创新创业基础', '就业指导',
    '大学体育', '军事技能', 'C语言程序设计', 'Python程序设计',
    '数据库原理与应用', '网页设计与制作', '统计学', '经济法'
  ];
}
/* 归一化：全角转半角，去空白与标点，只剩中文、数字、字母（大写）。 */
function normOcrText(s) {
  return String(s == null ? '' : s)
    .replace(/[Ａ-Ｚａ-ｚ０-９]/g, function (ch) { return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0); })
    .replace(/[（(]/g, '(').replace(/[）)]/g, ')')
    .replace(/[\s|“”"'、，,。:：;；·•\-_~\[\]()<>《》]/g, '')
    .toUpperCase();
}
/* 教室码归一化：只剩大写字母＋数字，如 K1-505 → K1505。 */
function normRoomCode(s) {
  return String(s == null ? '' : s).toUpperCase().replace(/[^A-Z0-9]/g, '');
}
function lcsLen(a, b) {
  a = String(a || ''); b = String(b || '');
  if (!a || !b) return 0;
  var prev = [], cur = [], i, j;
  for (j = 0; j <= b.length; j++) prev[j] = 0;
  for (i = 1; i <= a.length; i++) {
    cur[0] = 0;
    for (j = 1; j <= b.length; j++) {
      cur[j] = a.charAt(i - 1) === b.charAt(j - 1) ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
    }
    var tmp = prev; prev = cur; cur = tmp;
  }
  return prev[b.length];
}
/* 字符串相似度：LCS 的 Dice 系数，中文短文本够用。 */
function strSim(a, b) {
  a = String(a || ''); b = String(b || '');
  if (!a || !b) return 0;
  if (a === b) return 1;
  return 2 * lcsLen(a, b) / (a.length + b.length);
}
function jaccardWeeks(a, b) {
  a = a || []; b = b || [];
  if (!a.length || !b.length) return 0;
  var inB = {}, inter = 0;
  b.forEach(function (x) { inB[x] = 1; });
  a.forEach(function (x) { if (inB[x]) inter++; });
  var union = a.length + b.length - inter;
  return union ? inter / union : 0;
}
function weeksLabelOf(weeks) {
  var w = (weeks || []).slice().sort(function (a, b) { return a - b; });
  if (!w.length) return '';
  if (w.length === 1) return w[0] + '周';
  var min = w[0], max = w[w.length - 1];
  if (w.length === max - min + 1) return min + '-' + max + '周';
  var odd = w.every(function (x) { return x % 2 === 1; });
  var even = w.every(function (x) { return x % 2 === 0; });
  if (odd) return min + '-' + max + '周（单周）';
  if (even) return min + '-' + max + '周（双周）';
  return w.join('、') + '周';
}
/* 从格子原始文本里抠周次（比解析出的 weeks 更可信：解析可能把节次
   “[1-2节]”误当周次，如 s20 的 4-1 格被解析成 [1,2]，原文里其实有 [5-19）。
   规则：首选区间后面紧跟“周”（中间最多夹 3 个杂字，如 [5-19Ye:周]）；
   其次整格只有一个区间且没有“节”；最后才认“19周”这种单周写法。
   区间前面紧挨着字母/数字时当成教室码（如 K4-105 里的 4-105）跳过，
   但 t/T 开头（如 t18-19）是 Tesseract 把“[”认劈了，照认。 */
function extractOcrWeeks(rawText) {
  var compact = String(rawText == null ? '' : rawText).replace(/\s+/g, '');
  if (!compact || /每周/.test(compact)) return null; // “每周”是本校 5–19 周的简写，纠错层不猜
  compact = compact
    .replace(/([-~～])[|/]+(?=\d)/g, '$1')
    .replace(/(\d)[|/]+(?=[-~～])/g, '$1')
    .replace(/(\d)_(\d)/g, '$1-$2');
  var odd = /单周/.test(compact) || (/单/.test(compact) && !/双/.test(compact));
  var even = /双周/.test(compact);
  var applyParity = function (weeks) {
    if (odd) return weeks.filter(function (w) { return w % 2 === 1; });
    if (even) return weeks.filter(function (w) { return w % 2 === 0; });
    return weeks;
  };
  var re = /(\d+)[-~～](\d+)/g, m, best = null, bestDist = 1e9, ranges = [];
  while ((m = re.exec(compact))) {
    var before = compact.charAt(m.index - 1) || '';
    if (/[A-Za-z0-9]/.test(before) && before !== 't' && before !== 'T') continue;
    var a = Math.min(+m[1], +m[2]), b = Math.max(+m[1], +m[2]);
    if (a < 1 || b > 30 || a >= b) continue;
    ranges.push({ a: a, b: b });
    var after = compact.slice(re.lastIndex, re.lastIndex + 5);
    var zhouAt = after.indexOf('周');
    if (zhouAt >= 0 && zhouAt <= 3 && zhouAt < bestDist) { bestDist = zhouAt; best = { a: a, b: b }; }
  }
  if (best) return applyParity(weeksRange(best.a, best.b));
  if (ranges.length === 1 && !/节/.test(compact)) return applyParity(weeksRange(ranges[0].a, ranges[0].b));
  if (!ranges.length) {
    var sm = compact.match(/(\d+)周/);
    if (sm && +sm[1] >= 1 && +sm[1] <= 30) return [+sm[1]];
  }
  return null;
}
/* 教室码模糊比对：右对齐逐位比，数字位必须全对（K1-506 不是 K1-505），
   字母位认错算 OCR 混淆（如 lka-103 里的 l/a），给 0.8；完全一致给 1。
   数字位错一位直接 0——同楼不同教室只差一位数，不能含糊。 */
function roomTokenScore(token, refRoom) {
  var t = normRoomCode(token), r = normRoomCode(refRoom);
  if (!t || !r) return 0;
  if (t === r) return 1;
  if (t.indexOf(r) >= 0 || r.indexOf(t) >= 0) return 0.9;
  var i = t.length - 1, j = r.length - 1, match = 0, total = r.length;
  while (i >= 0 && j >= 0) {
    var ct = t.charAt(i), cr = r.charAt(j);
    if (/\d/.test(ct) && /\d/.test(cr) && ct !== cr) return 0;
    if (ct === cr) match++;
    i--; j--;
  }
  return match / total >= 0.6 ? 0.8 : 0;
}
/* 词条打分：名字（解析名、各词、汉字连串、整格归一化文本取最高）0.45、
   老师（名字各字在原文里出现比例，或解析出的老师相似度取高）0.20、
   教室（教室码比对）0.15、周次（Jaccard）0.20；缺失的信号不参与加权。 */
function scoreCorrectionEntry(entry, rawText, parsed) {
  var raw = String(rawText || '');
  var compact = normOcrText(raw);
  var nameNorm = normOcrText(entry.name);
  var candidates = [];
  if (parsed && parsed.name && !/^待确认/.test(parsed.name)) candidates.push(normOcrText(parsed.name));
  raw.split(/[\s\n]+/).forEach(function (w) { var n = normOcrText(w); if (n) candidates.push(n); });
  var cjkJoined = (raw.match(/[\u4e00-\u9fa5]+/g) || []).join('');
  if (cjkJoined) candidates.push(cjkJoined);
  if (compact) candidates.push(compact);
  var nameSim = 0;
  candidates.forEach(function (c) { var s = strSim(c, nameNorm); if (s > nameSim) nameSim = s; });
  var teacherSim = null;
  if (entry.teacher) {
    var tNorm = normOcrText(String(entry.teacher).replace(/[（(].*$/, ''));
    var tSim = 0;
    if (tNorm) {
      var found = 0;
      for (var i = 0; i < tNorm.length; i++) if (compact.indexOf(tNorm.charAt(i)) >= 0) found++;
      tSim = found / tNorm.length;
    }
    if (parsed && parsed.teacher) {
      var pSim = strSim(normOcrText(parsed.teacher), tNorm);
      if (pSim > tSim) tSim = pSim;
    }
    teacherSim = tSim;
  }
  var roomSim = null;
  var refRoom = normRoomCode(entry.roomShort || entry.room);
  if (refRoom) {
    var rSim = 0;
    var tokens = raw.match(/[A-Za-z][A-Za-z0-9-]*\d[0-9A-Za-z-]*/g) || [];
    tokens.forEach(function (tok) {
      var s = roomTokenScore(tok, refRoom);
      if (s > rSim) rSim = s;
    });
    if (parsed && parsed.room && normRoomCode(parsed.room) === refRoom) rSim = 1;
    roomSim = rSim;
  }
  var ocrWeeks = extractOcrWeeks(raw);
  if ((!ocrWeeks || !ocrWeeks.length) && parsed && parsed.weeks && parsed.weeks.length) ocrWeeks = parsed.weeks.slice();
  var weeksSim = null;
  if (entry.weeks && entry.weeks.length && ocrWeeks && ocrWeeks.length) weeksSim = jaccardWeeks(ocrWeeks, entry.weeks);
  var sum = 0.45 * nameSim, wsum = 0.45;
  if (teacherSim !== null) { sum += 0.20 * teacherSim; wsum += 0.20; }
  if (roomSim !== null) { sum += 0.15 * roomSim; wsum += 0.15; }
  if (weeksSim !== null) { sum += 0.20 * weeksSim; wsum += 0.20; }
  return { score: wsum ? sum / wsum : 0, nameSim: nameSim, teacherSim: teacherSim, roomSim: roomSim, weeksSim: weeksSim, ocrWeeks: ocrWeeks };
}
/* 两个词条纠出来的字段是否完全一样（同名课在不同位置出现时字段相同，
   第二名不构成歧义，不用卡差距）。 */
function sameCorrectionFields(a, b) {
  if (!a || !b) return false;
  return a.name === b.name && (a.teacher || '') === (b.teacher || '') &&
    normRoomCode(a.roomShort || a.room) === normRoomCode(b.roomShort || b.room) &&
    JSON.stringify((a.weeks || []).slice().sort(function (x, y) { return x - y; })) ===
    JSON.stringify((b.weeks || []).slice().sort(function (x, y) { return x - y; }));
}
/* 词典：sources 是 [{classId, className, courses}]（仓库课表 JSON 的 courses
   原样传入）；晚自习排除；同名同老师同教室同周次的条目合并成一条，positions
   记下它出现过的所有（班级，星期，时段）；内置常见课名只补仓库里没有的名字。 */
function buildCorrectionDict(sources, commonNames) {
  var dict = [], byKey = {};
  (sources || []).forEach(function (src) {
    (src.courses || []).forEach(function (c) {
      if (!c || !c.name || c.name === '晚自习') return;
      var key = [normOcrText(c.name), normOcrText(c.teacher || ''), normRoomCode(c.roomShort || c.room), (c.weeks || []).join(',')].join('|');
      var entry = byKey[key];
      if (!entry) {
        entry = { name: c.name, teacher: c.teacher || '', room: c.room || '', roomShort: c.roomShort || '', weeks: (c.weeks || []).slice(), weeksLabel: c.weeksLabel || '', positions: [], source: 'repo' };
        byKey[key] = entry;
        dict.push(entry);
      }
      entry.positions.push({ classId: src.classId || '', weekday: c.weekday, slot: c.slot });
    });
  });
  var names = commonNames || commonCourseNames();
  names.forEach(function (n) {
    var dup = false;
    dict.forEach(function (e) { if (normOcrText(e.name) === normOcrText(n)) dup = true; });
    if (!dup) dict.push({ name: n, teacher: '', room: '', roomShort: '', weeks: null, positions: [], source: 'common' });
  });
  return dict;
}
/* 纠错主函数（纯函数）：courses 是 parseOcrResult 的解析结果，rawCells 是
   “星期-时段”→格子原始文本，dict 是 buildCorrectionDict 的词典。
   opts: {knownClassId（已知班级才触发 Tier 2）, threshold（默认 0.5）,
   margin（默认 0.05）}。返回 {courses（已纠正的副本）, corrections:
   [{key, tier, fields, name}]}，供界面报“已自动纠正 X 处”。 */
function correctOcrCourses(courses, rawCells, dict, opts) {
  opts = opts || {};
  var threshold = typeof opts.threshold === 'number' ? opts.threshold : 0.5;
  var margin = typeof opts.margin === 'number' ? opts.margin : 0.05;
  var knownClassId = opts.knownClassId || null;
  var list = Array.isArray(courses) ? courses : [];
  var cells = rawCells || {};
  var entries = Array.isArray(dict) ? dict : [];
  var repoEntries = entries.filter(function (e) { return e.source !== 'common'; });
  var commonEntries = entries.filter(function (e) { return e.source === 'common'; });
  var sortedWeeks = function (w) { return (w || []).slice().sort(function (a, b) { return a - b; }); };
  var out = [], corrections = [];
  list.forEach(function (course) {
    var c = {};
    Object.keys(course || {}).forEach(function (k) { c[k] = course[k]; });
    if (Array.isArray(c.weeks)) c.weeks = c.weeks.slice();
    var key = c.weekday + '-' + c.slot;
    var raw = cells[key] || '';
    var adopted = null, tier = 0, partialPool = null;
    // Tier 1a：仓库词条
    var scored = repoEntries.map(function (e) {
      var s = scoreCorrectionEntry(e, raw, c);
      return { entry: e, score: s.score, detail: s };
    }).sort(function (a, b) { return b.score - a.score; });
    var best = scored[0] || null;
    var bestRepoScore = best ? best.score : 0;
    var floorOk = function (d) {
      var nameOk = d.nameSim >= 0.35;
      var strongPair = (d.teacherSim !== null && d.teacherSim >= 0.5) && (d.roomSim !== null && d.roomSim >= 0.75);
      return nameOk || strongPair;
    };
    if (best && best.score >= threshold && floorOk(best.detail)) {
      // 与最佳只差 margin 以内、且字段不完全相同的词条是“对手”：直接认领会猜错，
      // 先记下来走共识（只采纳对手们都一致的字段），已知班级则先让 Tier 2 按位置定。
      var rivals = scored.filter(function (s) {
        return s !== best && s.score >= best.score - margin && !sameCorrectionFields(best.entry, s.entry);
      });
      if (!rivals.length) { adopted = best.entry; tier = 1; }
      else partialPool = [best.entry].concat(rivals.map(function (s) { return s.entry; }));
    }
    // Tier 1b：仓库没有接近的，才看内置常见课名（只纠名字，阈值更高）
    if (!adopted && !partialPool && bestRepoScore < 0.45) {
      var cBest = null, cScore = 0;
      commonEntries.forEach(function (e) {
        var s = scoreCorrectionEntry(e, raw, c);
        if (s.score > cScore) { cScore = s.score; cBest = e; }
      });
      if (cBest && cScore >= 0.6) { adopted = cBest; tier = 1; }
    }
    // Tier 2：已知班级的位置兜底。位置上有唯一词条时以位置为准：
    // 没认领时直接兜底；Tier 1 认领了别的课（名字不同）也按位置纠正，
    // 因为已知班级在该位置的课表就是标准答案（v2.5.6）。
    if (knownClassId) {
      var atPos = [];
      repoEntries.forEach(function (e) {
        (e.positions || []).forEach(function (p) {
          if (p.classId === knownClassId && p.weekday === c.weekday && p.slot === c.slot && atPos.indexOf(e) < 0) atPos.push(e);
        });
      });
      if (atPos.length === 1 && adopted !== atPos[0]) {
        // 位置词条优先于同名兄弟词条（同一门课不同时段周次可能不同，如高数单周/全周）
        adopted = atPos[0]; tier = 2; partialPool = null;
      } else if (atPos.length === 1 && adopted === atPos[0]) {
        tier = 2; // 位置与认领一致：位置确认，周次/教室按词典为准
      }
    }
    // 字段采纳：整门照抄，或只采纳共识字段（对手们都一致的才动）
    var applyFields = function (ref, onlyConsensus, force) {
      var fields = [];
      if (ref.name && c.name !== ref.name) { fields.push('name'); c.name = ref.name; }
      if (ref.teacher && c.teacher !== ref.teacher) { fields.push('teacher'); c.teacher = ref.teacher; }
      if (ref.room) {
        var parsedRoom = normRoomCode(c.room);
        var refShort = normRoomCode(ref.room);
        // 只保留“更详细”的解析教室（如 M201VBSE 比 M201 详细）；截断的（如 K3-）按词典补全（v2.5.7）。
        // 非已知班级时，解析出的干净教室号（如 K1-505）不被词典覆盖——邻班同课不同教室很常见（v2.5.8）。
        var keepParsed = parsedRoom && (parsedRoom === refShort || parsedRoom.indexOf(refShort) === 0 ||
          (!force && /^[A-Z]\d{3,4}$/.test(parsedRoom)));
        if (!keepParsed && parsedRoom !== refShort) { fields.push('room'); c.room = ref.room; }
      }
      if (ref.weeks && ref.weeks.length) {
        var ocrW = extractOcrWeeks(raw);
        if ((!ocrW || !ocrW.length) && c.weeks && c.weeks.length) ocrW = c.weeks.slice();
        // Tier 2 位置为准时周次无条件采纳词典（解析周次可能被节次污染，如 5-19 认成 5-6）。
        // 非已知班级时，图上认出的周次优先；只有解析周次与词典几乎不重叠
        // （多半被节次污染，如 5-19 认成 5-6）时才用词典周次（v2.5.8）。
        var weeksOk = force || !ocrW || !ocrW.length || jaccardWeeks(ocrW, ref.weeks) < 0.2;
        if (weeksOk && JSON.stringify(sortedWeeks(c.weeks)) !== JSON.stringify(sortedWeeks(ref.weeks))) {
          fields.push('weeks');
          c.weeks = ref.weeks.slice();
          var label = ref.weeksLabel || weeksLabelOf(c.weeks);
          c.weeksText = label; c.weeksLabel = label;
        } else if (ref.weeksLabel && c.weeksText !== ref.weeksLabel &&
                   JSON.stringify(sortedWeeks(c.weeks)) === JSON.stringify(sortedWeeks(ref.weeks))) {
          // 周次数组对、只是标签写法不同（如 [19] 写成“19周”而课表是“18-19周（单周）”）：用课表原标签
          c.weeksText = ref.weeksLabel; c.weeksLabel = ref.weeksLabel;
        }
      }
      return fields;
    };
    var fields = [];
    if (adopted) {
      var ref = adopted.source === 'common'
        ? { name: adopted.name }
        : { name: adopted.name, teacher: adopted.teacher, room: adopted.roomShort || adopted.room, roomFull: adopted.room, weeks: adopted.weeks, weeksLabel: adopted.weeksLabel };
      fields = applyFields(ref, false, tier === 2);
    } else if (partialPool) {
      var first = partialPool[0];
      var agree = function (get) {
        var v = get(first);
        for (var i = 1; i < partialPool.length; i++) if (get(partialPool[i]) !== v) return null;
        return v;
      };
      var agreeName = agree(function (e) { return e.name; });
      var agreeTeacher = agree(function (e) { return e.teacher || ''; }) || null;
      var agreeRoom = agree(function (e) { return normRoomCode(e.roomShort || e.room); });
      var agreeWeeks = agree(function (e) { return JSON.stringify(sortedWeeks(e.weeks)); });
      fields = applyFields({
        name: agreeName,
        teacher: agreeTeacher,
        room: agreeRoom ? (first.roomShort || first.room) : null,
        roomFull: first.room,
        weeks: agreeWeeks ? first.weeks : null
      }, true);
    }
    if (fields.length) corrections.push({ key: key, tier: tier || 1, fields: fields, name: c.name });
    out.push(c);
  });
  // 纠错后去重（v2.5.6）：同一位置同一门课只留一行；同位置有真课名时丢掉“待确认课程”占位行
  var deduped = [];
  out.forEach(function (c) {
    var dup = deduped.some(function (d) {
      return d.weekday === c.weekday && d.slot === c.slot && d.name === c.name;
    });
    if (!dup) deduped.push(c);
  });
  deduped = deduped.filter(function (c) {
    if (!/^待确认/.test(c.name || '')) return true;
    return !deduped.some(function (d) {
      return d !== c && d.weekday === c.weekday && d.slot === c.slot && !/^待确认/.test(d.name || '');
    });
  });
  return { courses: deduped, corrections: corrections };
}

/* 从 OCR 原文表头里认班级（v2.5.6）：课表图顶部有“2026级电子商务（本科）2班”，
   归一化后能在原文里找到唯一仓库班级名，就认定是这个班，触发 Tier 2 位置兜底。
   找不到或找到多个都不认，避免猜错班。纯函数。 */
function detectKnownClassFromText(rawText, classes) {
  // 表头写法和仓库班名常对不齐：“2026级电子商务（本科）2班” vs “2026级电子商务本科2班”，
  // 两边都去掉空格、括号和本科/专科再比（本科/专科同名班会撞车，撞车时 hits>1 不认）。
  var norm = function (x) {
    return String(x || '').replace(/[\s（）()]/g, '').replace(/本科|专科/g, '');
  };
  var text = norm(rawText);
  if (!text) return null;
  var hits = [];
  (classes || []).forEach(function (c) {
    if (!c || !c.id || !c.name) return;
    var want = norm(c.name);
    if (want && text.indexOf(want) >= 0 && hits.indexOf(c.id) < 0) hits.push(c.id);
  });
  return hits.length === 1 ? hits[0] : null;
}

/* 从识别结果反推班级（v2.5.7）：表头班名常被 OCR 认碎，认不出班时看位置共识——
   纠错后的课若大量落在某个仓库班级的相同位置且同名、且几乎没有矛盾位置，
   就认定是这个班。必须同时数矛盾：同专业邻班（如电商 1 班 vs 2 班）共享很多
   相同位置的课，只数命中会误认；邻班的矛盾位置很多，真班几乎为零。纯函数。 */
function inferKnownClassFromCourses(courses, dict) {
  var list = (courses || []).filter(function (c) { return c && !/^待确认/.test(c.name || ''); });
  if (list.length < 8) return null;
  var posByClass = {};
  (dict || []).forEach(function (e) {
    if (e.source === 'common') return;
    (e.positions || []).forEach(function (p) {
      if (!p.classId) return;
      if (!posByClass[p.classId]) posByClass[p.classId] = {};
      posByClass[p.classId][p.weekday + '-' + p.slot] = e.name;
    });
  });
  var best = null, bestMatch = 0;
  Object.keys(posByClass).forEach(function (id) {
    var map = posByClass[id], match = 0, contra = 0;
    list.forEach(function (c) {
      var at = map[c.weekday + '-' + c.slot];
      if (!at) return;
      if (at === c.name) match++; else contra++;
    });
    if (match >= 8 && contra <= 2 && match >= contra * 4 && match > bestMatch) {
      best = id; bestMatch = match;
    }
  });
  return best;
}

/* 没认出来的格子按位置救援（v2.5.6）：已知班级时，某个位置的格子有字但没解析成课
   （如“体育”格被拆碎），而词典里该位置有唯一一门课、核对列表里该位置还没有课，
   就按词典把这门课补回来。返回 {courses, unparsed, rescued}。纯函数（makeImportRow 除外）。 */
function rescueUnparsedCourses(courses, unparsed, dict, knownClassId) {
  var out = (courses || []).slice();
  var left = [];
  var rescued = 0;
  (unparsed || []).forEach(function (u) {
    var done = false;
    if (knownClassId && u && u.weekday && u.row) {
      var atPos = [];
      (dict || []).forEach(function (e) {
        if (e.source === 'common') return;
        (e.positions || []).forEach(function (p) {
          if (p.classId === knownClassId && p.weekday === u.weekday && p.slot === u.row && atPos.indexOf(e) < 0) atPos.push(e);
        });
      });
      var occupied = out.some(function (c) { return c.weekday === u.weekday && c.slot === u.row; });
      if (atPos.length === 1 && !occupied) {
        var e = atPos[0];
        out.push(makeImportRow({
          name: e.name, teacher: e.teacher, room: e.roomShort || e.room,
          weekday: u.weekday, slot: u.row,
          weeksText: e.weeksLabel || weeksLabelOf(e.weeks)
        }));
        rescued++;
        done = true;
      }
    }
    if (!done) left.push(u);
  });
  return { courses: out, unparsed: left, rescued: rescued };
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
      week1Start: '2026-08-31',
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
  if (!valid.length) { alert('核对列表里没有能保存的课：每门课都要有课程名和正确的周次。识别错太多就换一张更清晰的课表截图重拍，或切到「手动输入」一门一门补。'); return; }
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
  var savedEntry = existing || LOCAL_CLASSES[LOCAL_CLASSES.length - 1];
  if (savedEntry && onboardingState.college) {
    savedEntry.college = onboardingState.college;
    savedEntry.major = onboardingState.major;
    savedEntry.grade = ONBOARDING_CATALOG.grade || '';
  }
  saveLocalClasses();
  renderClassSelect();
  renderLocalClassList();
  var pending = $('#import-pending');
  if (pending) pending.hidden = true;
  loadClass(id).then(function () {
    switchView('today'); // 导入成功自动绑定当前班级，回今日页直接看课
    mascotBurst('课表绑好啦');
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

/* ---------- 从 JSON 文件导入核对列表（v2.5.2） ---------- */
// 接受本站「导出 JSON」的格式 {meta, periods, courses}，也接受裸 courses 数组。
// 返回 {className, rows, skipped}；没有可用课程返回 null。
function parseTimetableJson(data) {
  var list = null, className = '';
  if (Array.isArray(data)) list = data;
  else if (data && Array.isArray(data.courses)) {
    list = data.courses;
    if (data.meta && data.meta.className) className = String(data.meta.className).trim();
  }
  if (!list) return null;
  var rows = [], skipped = 0;
  list.forEach(function (c) {
    if (!c || typeof c !== 'object') { skipped++; return; }
    var row = makeImportRow({
      name: c.name, teacher: c.teacher, room: c.room,
      weekday: c.weekday, slot: c.slot,
      weeksText: c.weeksText || c.weeksLabel || ''
    });
    // JSON 自带的 weeks 数组最权威（单双周已展开），有就直接用，不再重解析
    if (Array.isArray(c.weeks) && c.weeks.length) {
      var ws = c.weeks.map(Number).filter(function (w) { return isFinite(w) && w >= 1 && w <= 30; });
      ws.sort(function (a, b) { return a - b; });
      if (ws.length) {
        row.weeks = ws;
        if (c.weeksLabel) { row.weeksLabel = String(c.weeksLabel).trim(); row.weeksText = row.weeksLabel; }
      }
    }
    if (!row.name || !row.weeks || !row.weeks.length) { skipped++; return; }
    rows.push(row);
  });
  if (!rows.length) return null;
  return { className: className, rows: rows, skipped: skipped };
}
function importTimetableJsonFile(file) {
  var reader = new FileReader();
  reader.onload = function () {
    var parsed = null;
    try { parsed = parseTimetableJson(JSON.parse(reader.result)); } catch (e) { parsed = null; }
    if (!parsed) { alert('这个 JSON 里没有可导入的课表（需要 courses 列表）'); return; }
    var msg = '将载入 ' + parsed.rows.length + ' 门课' + (parsed.skipped ? '（跳过 ' + parsed.skipped + ' 行）' : '') + '。';
    if (importRows.length && !confirm('当前核对列表有 ' + importRows.length + ' 门课，导入会先清空它。' + msg + '继续吗？')) return;
    importRows = parsed.rows;
    var nameInput = $('#import-class-name');
    if (nameInput && !nameInput.value.trim() && parsed.className) nameInput.value = parsed.className;
    renderReviewList();
    alert(msg + '核对无误后点「保存这个班的课表」。');
  };
  reader.readAsText(file);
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
function loadOnboardingCatalog() {
  return fetch('data/onboarding.json', { cache: 'no-store' })
    .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
    .then(function (data) {
      if (!data || !Array.isArray(data.colleges)) throw new Error('invalid catalog');
      ONBOARDING_CATALOG = {
        classCount: Math.max(1, +data.classCount || 20),
        grade: data.grade || '2026级',
        colleges: data.colleges
      };
    })
    .catch(function () {
      ONBOARDING_CATALOG = { classCount: 20, grade: '2026级', colleges: [] };
    });
}
function init() {
  applyTheme();
  applySemesterStart();
  if (window.matchMedia) {
    var mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (mq.addEventListener) mq.addEventListener('change', applyTheme);
  }
  updateHeaderDate();
  viewWeek = currentWeek;
  loadDB();
  loadLocalClasses();
  mascotSettings = readMascotSettings();
  applyMascotSettings();
  ensureMascotPosition();
  bindEvents();
  applyPanelOrder();
  renderStudyExtras();
  renderSettings();
  setInterval(renderToday, 60000); // 每分钟刷新今日倒计时（无班级时只刷新欢迎卡）
  Promise.all([
    fetch('data/classes.json', { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
      .then(function (data) { CLASSES = (data && data.classes) || []; })
      .catch(function () {
        // classes.json 读不到时只用来解析「已保存」的班级 id，不再给新访客自动选班
        CLASSES = [{
          id: '2026-dianshang-2',
          name: '2026级电子商务本科2班',
          file: 'timetable-2026-dianshang-2.json',
          college: '经济管理学院',
          major: '电子商务（本科）',
          grade: '2026级',
          classNo: 2
        }];
      }),
    loadOnboardingCatalog()
  ])
    .then(function () {
      renderClassSelect();
      var saved = null;
      try { saved = localStorage.getItem(LS_CLASS_KEY); } catch (e) { /* 忽略 */ }
      if (saved && findClass(saved)) {
        // 老用户：直接进已保存的班
        onboardingExistingUser(saved);
        return loadClass(saved).catch(function () {
          renderAll(); // classLoadFailed 已置位，今日 / 课表显示加载失败提示
        });
      }
      // 新访客：不默认任何班，显示欢迎卡 / 选班提示
      var sub = $('#brand-sub');
      if (sub) sub.textContent = '漯河食品工程职业大学';
      fillCourseSelects();
      renderAll();
      var onboardingRecord = readOnboardingRecord();
      if (!onboardingRecord || !onboardingRecord.completed) showOnboarding();
    });
}
document.addEventListener('DOMContentLoaded', init);
