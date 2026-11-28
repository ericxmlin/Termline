import { readPlanner, storageKey, saveItem, removeItem, setCompleted, importCanvas } from "./storage.js";
import { calendarFile } from "./calendar.js";
const $ = (s, root = document) => root.querySelector(s);
const all = (s, root = document) => [...root.querySelectorAll(s)];
const types = { ddl: "DDL", exam: "考试", event: "活动" };
const content = $("#content"), editor = $("#editor"), form = $("#event-form");
const dateFmt = new Intl.DateTimeFormat("zh-CN", { month:"long", day:"numeric", weekday:"short" });
const clock = new Intl.DateTimeFormat("zh-CN", { hour:"2-digit", minute:"2-digit", hour12:false });
const monthFmt = new Intl.DateTimeFormat("zh-CN", { year:"numeric", month:"long" });
let state = {items:[],lastImport:null}, view = "week", filter = "all", week = 0, toastTimer, currentEdit, storageAvailable = true;
let month = new Date(), selected = dayKey(new Date());
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[c]);
const localDate = key => new Date(key + "T12:00:00");
const eventDate = i => i.allDay ? localDate(i.at) : new Date(i.at);
const sorted = items => [...items].sort((a,b) => eventDate(a) - eventDate(b) || a.title.localeCompare(b.title));
const tag = (kind, text = types[kind]) => '<span class="tag ' + kind + '">' + esc(text) + '</span>';
function dayKey(d) { return [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"), String(d.getDate()).padStart(2,"0")].join("-"); }
function addDays(d,n) { const copy = new Date(d); copy.setDate(copy.getDate()+n); return copy; }
function startWeek(d) { const day = new Date(d.getFullYear(), d.getMonth(), d.getDate()); return addDays(day,-((day.getDay()+6)%7)); }
function localInput(d) { return dayKey(d) + "T" + String(d.getHours()).padStart(2,"0") + ":" + String(d.getMinutes()).padStart(2,"0"); }
function due(i) { return i.allDay ? eventDate(i).setHours(23,59,0,0) : eventDate(i).getTime(); }
function toast(message) { const el = $("#toast"); el.textContent = message; el.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => el.hidden = true, 4100); }

function refresh() {
  try { state = readPlanner(); storageAvailable = true; }
  catch { storageAvailable = false; toast("无法读取浏览器中的事项。"); }
  render();
  reminders();
}
function apply(next) {
  state = next;
  render();
  reminders();
}
function row(i) {
  const context = [i.allDay ? "全天" : clock.format(eventDate(i)), i.course, i.source === "canvas" ? "Canvas" : "", i.reminders.length ? "提醒 " + i.reminders.length + " 次" : ""].filter(Boolean).join(" · ");
  return '<div class="row '+(i.done?"done":"")+'"><button class="complete" aria-pressed="'+i.done+'" aria-label="'+(i.done?"恢复待办":"标记完成")+'" data-done="'+esc(i.id)+'">'+(i.done?"✓":"")+'</button><button class="row-info" data-edit="'+esc(i.id)+'"><strong>'+esc(i.title)+'</strong><small>'+esc(context)+'</small></button>'+tag(i.kind)+'</div>';
}
function grouped(items) {
  const groups = new Map();
  for (const i of sorted(items)) {
    const key = dayKey(eventDate(i));
    const day = groups.get(key) || [];
    day.push(i); groups.set(key,day);
  }
  return [...groups].map(([key, day]) => '<h3 class="day-title">'+esc(dateFmt.format(localDate(key)))+'</h3>'+day.map(row).join("")).join("");
}
const empty = message => '<div class="empty">'+esc(message)+'</div>';
function weekView() {
  const start = addDays(startWeek(new Date()),7*week), end = addDays(start,7);
  const items = state.items.filter(i => eventDate(i) >= start && eventDate(i) < end);
  const visible = filter === "all" ? items : items.filter(i => i.kind === filter);
  const overdue = week === 0 ? state.items.filter(i => !i.done && i.kind === "ddl" && eventDate(i) < start) : [];
  const dateRange = dateFmt.format(start) + " – " + dateFmt.format(addDays(end,-1));
  const filters = Object.entries({ all:"全部", ...types }).map(([key,label]) => '<button class="chip" data-filter="'+key+'" aria-pressed="'+(filter===key)+'">'+label+'</button>').join("");
  return `<div class="hero"><div><h1>${week === 0 ? "本周待办" : "每周待办"}</h1><p class="sub">${esc(dateRange)}</p></div><div class="tools"><button class="icon" data-move="-1" aria-label="上一周">‹</button><button class="secondary" data-reset>本周</button><button class="icon" data-move="1" aria-label="下一周">›</button></div></div>
  <div class="summary"><div class="stat"><span>本周事项</span><strong>${items.length}</strong></div><div class="stat"><span>待完成</span><strong>${items.filter(i=>!i.done).length}</strong></div><div class="stat"><span>已完成</span><strong>${items.filter(i=>i.done).length}</strong></div></div>
  <div class="layout"><section class="panel"><div class="panel-head"><h2>每日日程</h2><div class="filters">${filters}</div></div>${overdue.length && (filter==="all" || filter==="ddl") ? '<h3 class="day-title">往周逾期</h3>'+sorted(overdue).map(row).join("") : ""}${visible.length ? grouped(visible) : empty("这周没有符合筛选的事项。")}</section>
  <div class="side-stack"><section class="panel"><div class="panel-head"><h2>Canvas 作业</h2></div><div class="panel-body"><p class="sub">${state.lastImport ? "重新导入可以更新作业截止时间。" : "导入 Canvas 日历文件，查看作业截止时间。"}</p><button class="secondary" data-settings>导入 Canvas</button></div></section>
  <section class="panel"><div class="panel-head"><h2>接下来</h2></div>${sorted(state.items.filter(i=>!i.done && due(i)>=Date.now())).slice(0,3).map(row).join("") || empty("暂无即将到期事项。")}</section></div></div>`;
}
function monthView() {
  const first = startWeek(new Date(month.getFullYear(),month.getMonth(),1));
  const days = Array.from({length:42},(_,n)=>addDays(first,n));
  const buckets = new Map();
  for (const i of sorted(state.items)) {
    const key = dayKey(eventDate(i));
    buckets.set(key,[...(buckets.get(key)||[]),i]);
  }
  const grid = days.map(d=>{
    const key = dayKey(d), items = buckets.get(key)||[];
    return '<button class="cell '+(d.getMonth()===month.getMonth()?"":"out ")+(key===dayKey(new Date())?"today":"")+'" aria-pressed="'+(key===selected)+'" aria-label="'+esc(dateFmt.format(d)+"，"+items.length+" 项")+'" data-day="'+key+'"><strong>'+d.getDate()+'</strong>'+items.slice(0,2).map(i=>tag(i.kind,i.title)).join("")+(items.length>2?'<small>+'+(items.length-2)+'</small>':"")+'</button>';
  }).join("");
  return `<div class="hero"><div><h1>月历</h1><p class="sub">${esc(monthFmt.format(month))}</p></div><div class="tools"><button class="icon" data-move="-1" aria-label="上个月">‹</button><button class="secondary" data-reset>今天</button><button class="icon" data-move="1" aria-label="下个月">›</button></div></div><section class="panel calendar">${["一","二","三","四","五","六","日"].map(d=>'<div class="weekday">'+d+'</div>').join("")}${grid}</section><div class="legend">${Object.keys(types).map(k=>tag(k)).join("")}</div><section class="panel details"><div class="panel-head"><h2>${esc(dateFmt.format(localDate(selected)))}</h2><button class="secondary" data-add-day>添加事项</button></div>${(buckets.get(selected)||[]).map(row).join("")||empty("这一天没有事项。")}</section>`;
}
function settingsView() {
  const count = state.items.filter(item=>item.source==="canvas").length;
  return `<div class="hero"><div><h1>导入与设置</h1><p class="sub">事项保存在此浏览器。换设备或清除网站数据后，需要重新录入或导入。</p></div></div>
  <div class="settings-grid">
  <section class="panel"><div class="panel-head"><h2>Canvas 作业</h2></div><div class="panel-body">
  <p class="sub">在 Canvas 的 Calendar 中打开 Calendar Feed，下载 .ics 文件后在此导入。Canvas 改期后，下载新文件并重新导入。</p>
  <form id="canvas-form"><label>Canvas 日历文件<input name="calendar" type="file" accept=".ics,text/calendar" required></label><div class="tools"><button class="primary" type="submit">导入作业</button></div></form>
  <p class="sub" id="canvas-status">${state.lastImport ? "最近导入 "+esc(new Date(state.lastImport).toLocaleString("zh-CN"))+" · "+count+" 条作业" : "尚未导入"}</p></div></section>
  <section class="panel"><div class="panel-head"><h2>提醒</h2></div><div class="panel-body">
  <p class="sub">网页打开时会检查提醒。要在关闭网页后收到提醒，可以把未完成事项和提醒导入系统日历。</p>
  <div class="tools"><button class="secondary" data-notifications>启用桌面通知</button><button class="secondary" data-export>导出日历提醒</button></div>
  </div></section></div>`;
}
function render() {
  const names = {week:"本周待办",month:"月历",settings:"导入与设置"};
  $("#breadcrumb").textContent = "课周 / " + names[view];
  $("#storage-status").textContent = storageAvailable ? "仅保存在此浏览器" : "浏览器存储不可用";
  for (const nav of all("[data-view]")) {
    if (nav.dataset.view === view) nav.setAttribute("aria-current","page"); else nav.removeAttribute("aria-current");
  }
  content.innerHTML = ({week:weekView,month:monthView,settings:settingsView})[view]();
}
function openEditor(item, date) {
  currentEdit = item;
  form.reset();
  $("#form-error").textContent = "";
  $("#edit-heading").textContent = item ? "编辑事项" : "新建事项";
  const imported = item?.source === "canvas";
  $("#import-help").hidden = !imported;
  $("#remove").hidden = !item || imported;
  form.elements.title.readOnly = Boolean(imported);
  form.elements.at.readOnly = Boolean(imported);
  const d = date ? localDate(date) : new Date();
  d.setHours(23,59,0,0);
  form.elements.title.value = item?.title || "";
  form.elements.kind.value = item?.kind || "ddl";
  form.elements.at.value = localInput(item ? eventDate(item) : d);
  form.elements.course.value = item?.course || "";
  form.elements.note.value = item?.note || "";
  form.elements.course.readOnly = Boolean(imported);
  for (const box of all("[name=lead]",form)) box.checked = (item?.reminders || [1440]).includes(Number(box.value));
  editor.showModal();
}
async function action(button, fn) {
  button.disabled = true;
  try { await fn(); } catch(e) { toast(e.message); } finally { button.disabled = false; }
}
$("#add").onclick = () => openEditor(null,view==="month"?selected:null);
$("#close").onclick = () => editor.close();
$("#remove").onclick = e => {
  if (confirm("确定删除这条事项？")) action(e.currentTarget, async()=>{
    apply(removeItem(currentEdit.id)); editor.close(); toast("已删除");
  });
};
form.onsubmit = async e => {
  e.preventDefault();
  const button = e.submitter;
  button.disabled = true;
  const fields = new FormData(form);
  try {
    const body = {title:fields.get("title"),kind:fields.get("kind"),course:fields.get("course"),note:fields.get("note"),at:new Date(fields.get("at")).toISOString(),reminders:fields.getAll("lead").map(Number)};
    apply(saveItem(currentEdit?.id,body));
    editor.close(); toast("已保存");
  } catch (error) { $("#form-error").textContent = error.message; }
  finally { button.disabled = false; }
};
document.addEventListener("click", async e => {
  const b = e.target.closest("button");
  if (!b) return;
  const d = b.dataset;
  if (d.view || "settings" in d) { view = d.view || "settings"; render(); return; }
  if (d.filter) { filter = d.filter; render(); }
  if (d.move) {
    if (view === "week") week+=Number(d.move);
    else { month = new Date(month.getFullYear(),month.getMonth()+Number(d.move),1); selected = dayKey(month); }
    render();
  }
  if ("reset" in d) { week=0; month=new Date(); selected=dayKey(month); render(); }
  if (d.day) { selected=d.day; if (localDate(selected).getMonth()!==month.getMonth()) month=localDate(selected); render(); }
  if ("addDay" in d) openEditor(null,selected);
  if (d.edit) openEditor(state.items.find(i=>i.id===d.edit));
  if (d.done) action(b,async()=>{
    const item = state.items.find(i=>i.id===d.done);
    if (!item) return;
    apply(setCompleted(d.done,!item.done));
    toast(item.done?"已恢复待办":"已标记完成");
  });
  if ("notifications" in d) action(b,async()=>{
    if (!("Notification" in window)) throw Error("此浏览器不支持桌面通知。");
    const permission = await Notification.requestPermission();
    toast(permission === "granted" ? "已启用桌面通知。请保持网页打开。" : "请在浏览器设置中允许通知。");
    await reminders();
  });
  if ("export" in d) {
    const url = URL.createObjectURL(new Blob([calendarFile(state.items)],{type:"text/calendar;charset=utf-8"}));
    const link = document.createElement("a");
    link.href = url;
    link.download = "campus-week.ics";
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
});
document.addEventListener("submit", e=>{
  if (e.target.id !== "canvas-form") return;
  e.preventDefault();
  const file = e.target.elements.calendar.files[0];
  action(e.submitter,async()=>{
    if (!file?.size || file.size>4000000) throw Error("请选择 4 MB 以内的 Canvas 日历文件。");
    apply(importCanvas(await file.text(),Intl.DateTimeFormat().resolvedOptions().timeZone));
    toast("Canvas 作业已导入");
  });
});
let service;
if ("serviceWorker" in navigator) service = navigator.serviceWorker.register("./sw.js").catch(()=>null);
const seenReminders = new Set();
async function reminders() {
  if (!storageAvailable) return;
  const now = Date.now();
  for (const item of state.items) {
    if (item.done) continue;
    for (const lead of item.reminders) {
      const time = due(item)-lead*60000;
      if (time > now || now-time > 10*60000) continue;
      const key = "reminder:"+item.id+":"+time;
      if (document.hidden && !("Notification" in window && Notification.permission==="granted")) continue;
      if (seenReminders.has(key)) continue;
      seenReminders.add(key);
      const message = item.title+" · "+(lead?"即将到期":"到期提醒");
      toast(message);
      if ("Notification" in window && Notification.permission==="granted") {
        const reg = await service;
        if (reg) await reg.showNotification("课周", {body:message,tag:key,icon:new URL("./icon-192.png",import.meta.url).href}).catch(()=>{});
      }
    }
  }
}
refresh();
setInterval(reminders,25000);
window.addEventListener("storage",event=>{ if (event.key===storageKey && !editor.open) refresh(); });
document.addEventListener("visibilitychange",()=>{ if (!document.hidden && !editor.open) refresh(); });
