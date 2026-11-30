import { locale, t, setLanguage } from "./i18n.js";
import { readPlanner, storageKey, kinds, itemEnd, saveItem, removeItem, setCompleted, importCanvas, importSchedule } from "./storage.js";
import { calendarFile } from "./calendar.js";
const $ = (s, root = document) => root.querySelector(s);
const all = (s, root = document) => [...root.querySelectorAll(s)];
const content = $("#content"), editor = $("#editor"), form = $("#event-form");
const languagePicker = $("#language-picker");
const languageOptions = all("[data-language]",languagePicker);
const languageTrigger = $("summary",languagePicker);
let dateFmt, clock, monthFmt, weekdayFmt;
function localizePage() {
  const lang = locale();
  document.documentElement.lang = lang;
  document.title = t("pageTitle");
  dateFmt = new Intl.DateTimeFormat(lang, {month:"long",day:"numeric",weekday:"short"});
  clock = new Intl.DateTimeFormat(lang, {hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
  monthFmt = new Intl.DateTimeFormat(lang, {year:"numeric",month:"long"});
  weekdayFmt = new Intl.DateTimeFormat(lang, {weekday:"short"});
  for (const element of all("[data-i18n]")) element.textContent = t(element.dataset.i18n);
  for (const element of all("[data-i18n-attr]")) {
    const [attribute,key] = element.dataset.i18nAttr.split(":");
    element.setAttribute(attribute,t(key));
  }
  const selectedLanguage = lang === "en-US" ? "en" : "zh-CN";
  for (const button of languageOptions) {
    button.setAttribute("aria-pressed",String(button.dataset.language === selectedLanguage));
  }
}
let state = {items:[],lastImport:null}, view = "week", filter = "all", week = 0, toastTimer, currentEdit, storageAvailable = true;
let month = new Date(), selected = dayKey(new Date()), futureExpanded = false;
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[c]);
const localDate = key => new Date(key + "T12:00:00");
const eventDate = i => i.allDay ? localDate(i.at) : new Date(i.at);
const calendarTitle = item => item.course ? item.title+" - "+item.course : item.title;
const sorted = items => [...items].sort((a,b) => eventDate(a) - eventDate(b) || a.title.localeCompare(b.title));
const tag = (kind, text = t(kind)) => '<span class="tag ' + kind + '">' + esc(text) + '</span>';
function dayKey(d) { return [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"), String(d.getDate()).padStart(2,"0")].join("-"); }
function addDays(d,n) { const copy = new Date(d); copy.setDate(copy.getDate()+n); return copy; }
function startWeek(d) { const day = new Date(d.getFullYear(), d.getMonth(), d.getDate()); return addDays(day,-((day.getDay()+6)%7)); }
function enteredDateTime(date, time) {
  const match = /^(\d{1,2}):([0-5]\d)$/.exec(time.trim());
  if (!date || !match || Number(match[1])>23) throw Error(t("invalidTime"));
  const hour = Number(match[1]), minute = Number(match[2]);
  const result = new Date(date+"T"+match[1].padStart(2,"0")+":"+match[2]);
  if (!Number.isFinite(result.getTime()) || dayKey(result)!==date || result.getHours()!==hour || result.getMinutes()!==minute) {
    throw Error(t("invalidTime"));
  }
  return result.toISOString();
}
function due(i) { return i.allDay ? eventDate(i).setHours(23,59,0,0) : eventDate(i).getTime(); }
function reminderTimes(item) {
  const deadline = due(item);
  return new Set([...item.reminders.map(lead=>deadline-lead*60000),...(item.reminderAt ? [Date.parse(item.reminderAt)] : [])]);
}
function toast(message) { const el = $("#toast"); el.textContent = message; el.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => el.hidden = true, 4100); }

function refresh() {
  try { state = readPlanner(); storageAvailable = true; }
  catch { storageAvailable = false; toast(t("unreadable")); }
  render();
  reminders();
}
function apply(next) {
  state = next;
  render();
  reminders();
}
function row(i) {
  const count = reminderTimes(i).size;
  const end = itemEnd(i);
  const time = i.allDay ? t("allDay") : clock.format(eventDate(i))+(end ? " – "+(dayKey(end)===dayKey(eventDate(i)) ? "" : dateFmt.format(end)+" ")+clock.format(end) : "");
  const context = [time, i.course, i.source === "canvas" ? "Canvas" : "", count ? t("reminderCount",count) : ""].filter(Boolean).join(" · ");
  return '<div class="row '+(i.done?"done":"")+'"><button class="complete" aria-pressed="'+i.done+'" aria-label="'+(i.done?t("restore"):t("complete"))+'" data-done="'+esc(i.id)+'">'+(i.done?"✓":"")+'</button><button class="row-info" data-edit="'+esc(i.id)+'"><strong>'+esc(i.title)+'</strong><small>'+esc(context)+'</small></button>'+tag(i.kind)+'</div>';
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
const hourHeight = 52;
const timelineCardHeight = 38;
const timeOfDay = date => date.getHours()*60 + date.getMinutes();
function timelineCard(item, day, time, placement = "", compact = false) {
  const label = [dateFmt.format(day),time,t(item.kind),calendarTitle(item),item.done?t("completed"):""].filter(Boolean).join(" · ");
  return `<button type="button" class="timeline-card ${item.kind}${item.done?" is-done":""}${compact?" timeline-card-compact":""}" data-edit="${esc(item.id)}" title="${esc(label)}" aria-label="${esc(label)}"${placement}><span>${time}</span><strong>${esc(calendarTitle(item))}</strong></button>`;
}
function timedCards(entries, day) {
  const cards = [];
  let group = [], laneEnds = [];
  function appendGroup() {
    for (const {item,time,top,height,lane} of group) {
      const width = 100/laneEnds.length;
      cards.push(timelineCard(item,day,time,` style="--card-top:${top}px;--card-height:${height}px;--card-left:${lane*width}%;--card-width:${width}%"`,height<32));
    }
    group = [];
    laneEnds = [];
  }
  for (const entry of entries.sort((a,b)=>a.minute-b.minute)) {
    const top = entry.minute*hourHeight/60;
    const height = entry.endMinute===null ? timelineCardHeight : Math.max(5,(entry.endMinute-entry.minute)*hourHeight/60);
    if (laneEnds.length && laneEnds.every(end=>end<=top)) appendGroup();
    const freeLane = laneEnds.findIndex(end=>end<=top);
    const lane = freeLane<0 ? laneEnds.length : freeLane;
    laneEnds[lane] = top+height;
    group.push({...entry,top,height,lane});
  }
  appendGroup();
  return cards.join("");
}
function weekTimeline(start, items) {
  const today = dayKey(new Date());
  const days = Array.from({length:7},(_,index)=>addDays(start,index));
  const slots = new Map(days.map(day=>[dayKey(day),{allDay:[],timed:[]}]));
  let firstMinute = Infinity;
  for (const item of sorted(items)) {
    const date = eventDate(item);
    const end = itemEnd(item);
    if (!end) {
      const slot = slots.get(dayKey(date));
      if (item.allDay) slot.allDay.push(item);
      else {
        const minute = timeOfDay(date);
        slot.timed.push({item,minute,endMinute:null,time:clock.format(date)});
        firstMinute = Math.min(firstMinute,minute);
      }
      continue;
    }
    for (const day of days) {
      const next = addDays(day,1);
      if (date>=next || end<=day) continue;
      const minute = date<day ? 0 : timeOfDay(date);
      const endMinute = end>=next ? 1440 : timeOfDay(end);
      const time = (date<day ? "00:00" : clock.format(date))+" – "+(end>=next ? "24:00" : clock.format(end));
      slots.get(dayKey(day)).timed.push({item,minute,endMinute,time});
      firstMinute = Math.min(firstMinute,minute);
    }
  }
  const headings = days.map(day=>{
    const current = dayKey(day)===today;
    return `<div class="timeline-date${current?" timeline-today":""}"${current?' aria-current="date"':""}><span>${weekdayFmt.format(day)}</span><strong>${day.getDate()}</strong></div>`;
  }).join("");
  const allDayRow = items.some(item=>item.allDay)
    ? '<div class="timeline-all-day"><span class="timeline-axis">'+t("allDay")+'</span>'+days.map(day=>`<div>${slots.get(dayKey(day)).allDay.map(item=>timelineCard(item,day,t("allDay"))).join("")}</div>`).join("")+'</div>'
    : "";
  const labels = Array.from({length:24},(_,hour)=>`<span>${String(hour).padStart(2,"0")}:00</span>`).join("");
  const columns = days.map(day=>{
    const key = dayKey(day);
    const current = key===today;
    return `<div class="timeline-day${current?" timeline-today":""}" role="group" aria-label="${esc(dateFmt.format(day))}">${timedCards(slots.get(key).timed,day)}</div>`;
  }).join("");
  const hasTimed = Number.isFinite(firstMinute);
  const initialScroll = Math.max(0,Math.floor((hasTimed?firstMinute:9*60)/60)-1)*hourHeight;
  return `<section class="panel week-timeline" aria-labelledby="timeline-title">
    <div class="panel-head timeline-controls">
      <button type="button" class="icon" data-move="-1" aria-label="${t("previousWeek")}">‹</button>
      <div class="timeline-heading">
        <h2 id="timeline-title">${t("timeline")}</h2>
        <div class="timeline-legend">${kinds.map(kind=>tag(kind)).join("")}</div>
      </div>
      <button type="button" class="icon" data-move="1" aria-label="${t("nextWeek")}">›</button>
    </div>
    <div class="timeline-viewport" style="--hour-height:${hourHeight}px;--timeline-card-height:${timelineCardHeight}px">
      <div class="timeline-grid">
        <div class="timeline-header"><div class="timeline-dates"><span class="timeline-axis">${t("time")}</span>${headings}</div></div>
        <div class="timeline-scroll" role="region" aria-label="${t("timelineLabel")}" tabindex="0" data-week-scroll="${dayKey(start)}:${filter}" data-start-scroll="${initialScroll}" data-has-timed="${hasTimed}">
          ${allDayRow}
          <div class="timeline-body"><div class="timeline-hours timeline-axis" aria-hidden="true">${labels}</div>${columns}</div>
        </div>
      </div>
    </div>
  </section>`;
}
function weekView() {
  const start = addDays(startWeek(new Date()),7*week), end = addDays(start,7);
  const items = state.items.filter(i => eventDate(i) >= start && eventDate(i) < end);
  const visible = filter === "all" ? items : items.filter(i => i.kind === filter);
  const timelineItems = visible.concat(state.items.filter(item=>
    (filter==="all" || item.kind===filter) && eventDate(item)<start && itemEnd(item)>start
  ));
  const future = state.items.filter(item=>eventDate(item)>=end && (filter==="all" || item.kind===filter));
  const futurePanel = future.length ? `<details class="panel future-panel" id="future-items"${futureExpanded?" open":""}><summary class="panel-head"><strong>${t("upcoming")}</strong><span>${t("itemCount",future.length)}</span></summary>${grouped(future)}</details>` : "";
  const overdue = week === 0 ? state.items.filter(i => !i.done && i.kind === "ddl" && eventDate(i) < start) : [];
  const dateRange = dateFmt.format(start) + " – " + dateFmt.format(addDays(end,-1));
  const filters = ["all", ...kinds].map(key => '<button class="chip" data-filter="'+key+'" aria-pressed="'+(filter===key)+'">'+t(key)+'</button>').join("");
  return `<div class="hero"><div><h1>${t("week")}</h1><p class="sub">${esc(dateRange)}</p></div><div class="tools"><button class="icon" data-move="-1" aria-label="${t("previousWeek")}">‹</button><button class="secondary" data-reset>${t("currentWeek")}</button><button class="icon" data-move="1" aria-label="${t("nextWeek")}">›</button></div></div>
  <div class="summary"><div class="stat"><span>${t("items")}</span><strong>${items.length}</strong></div><div class="stat"><span>${t("pending")}</span><strong>${items.filter(i=>!i.done).length}</strong></div><div class="stat"><span>${t("completed")}</span><strong>${items.filter(i=>i.done).length}</strong></div></div>
  <section class="panel"><div class="panel-head"><h2>${t("daily")}</h2><div class="filters">${filters}</div></div>${overdue.length && (filter==="all" || filter==="ddl") ? '<h3 class="day-title">'+t("overdue")+'</h3>'+sorted(overdue).map(row).join("") : ""}${visible.length ? grouped(visible) : empty(t("emptyWeek"))}</section>
  ${futurePanel}
  ${weekTimeline(start,timelineItems)}`;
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
    return '<button class="cell '+(d.getMonth()===month.getMonth()?"":"out ")+(key===dayKey(new Date())?"today":"")+'" aria-pressed="'+(key===selected)+'" aria-label="'+esc(dateFmt.format(d)+" · "+t("itemCount",items.length))+'" data-day="'+key+'"><strong>'+d.getDate()+'</strong>'+items.slice(0,2).map(i=>tag(i.kind,calendarTitle(i))).join("")+(items.length>2?'<small>+'+(items.length-2)+'</small>':"")+'</button>';
  }).join("");
  return `<div class="hero"><div><h1>${t("month")}</h1><p class="sub">${esc(monthFmt.format(month))}</p></div><div class="tools"><button class="icon" data-move="-1" aria-label="${t("previousMonth")}">‹</button><button class="secondary" data-reset>${t("today")}</button><button class="icon" data-move="1" aria-label="${t("nextMonth")}">›</button></div></div><section class="panel calendar">${Array.from({length:7},(_,index)=>weekdayFmt.format(addDays(first,index))).map(d=>'<div class="weekday">'+esc(d)+'</div>').join("")}${grid}</section><div class="legend">${kinds.map(k=>tag(k)).join("")}</div><section class="panel details"><div class="panel-head"><h2>${esc(dateFmt.format(localDate(selected)))}</h2><button class="secondary" data-add-day>${t("addOnDay")}</button></div>${(buckets.get(selected)||[]).map(row).join("")||empty(t("emptyDay"))}</section>`;
}
function settingsView() {
  const count = state.items.filter(item=>item.source==="canvas").length;
  return `<div class="hero"><div><h1>${t("settings")}</h1><p class="sub">${t("storageHelp")}</p></div></div>
  <div class="settings-grid">
  <section class="panel"><div class="panel-head"><h2>${t("canvas")}</h2></div><div class="panel-body">
  <p class="sub">${t("canvasHelp")}</p>
  <form id="canvas-form"><label>${t("canvasFile")}<input name="calendar" type="file" accept=".ics,text/calendar" required></label><div class="tools"><button class="primary" type="submit">${t("import")}</button></div></form>
  <p class="sub" id="canvas-status">${state.lastImport ? t("lastImport")+" "+esc(new Date(state.lastImport).toLocaleString(locale()))+" · "+t("assignmentCount",count) : t("noImport")}</p></div></section>
  <section class="panel"><div class="panel-head"><h2>${t("remindersHeading")}</h2></div><div class="panel-body">
  <p class="sub">${t("remindersHelp")}</p>
  <div class="tools"><button class="secondary" data-notifications>${t("notifications")}</button><button class="secondary" data-test-notification>${t("testNotification")}</button><button class="secondary" data-export>${t("export")}</button></div>
  </div></section>
  <section class="panel"><div class="panel-head"><h2>${t("scheduleTransfer")}</h2></div><div class="panel-body">
  <p class="sub">${t("scheduleHelp")}</p>
  <form id="schedule-form"><label>${t("scheduleFile")}<input name="calendar" type="file" accept=".ics,text/calendar" required></label><div class="tools">
  <button class="primary" type="submit">${t("importSchedule")}</button><button class="secondary" type="button" data-export-schedule>${t("exportSchedule")}</button></div></form>
  </div></section></div>`;
}
function enableTimelineOverscroll(timeline) {
  const atTop = () => timeline.scrollTop <= 0.5;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let topReached = false, touch;

  function reachTop(pull = 0) {
    if (topReached) return;
    topReached = true;
    if (reducedMotion.matches) return;
    const distance = Math.min(24, 8 + pull * 0.4);
    for (const row of timeline.children) {
      row.animate(
        [
          {transform:"translateY(0)",easing:"ease-out"},
          {transform:`translateY(${distance}px)`,offset:.16,easing:"ease-out"},
          {transform:"translateY(0)"}
        ],
        {duration:180}
      );
    }
  }

  function scrollAtTop(pull, event) {
    const remaining = Math.max(0,timeline.scrollTop);
    if (remaining>pull+0.5 || !event.cancelable) return;
    event.preventDefault();
    if (topReached && atTop()) {
      window.scrollBy({top:-pull,behavior:"instant"});
    } else {
      timeline.scrollTop = 0;
      reachTop(Math.max(0,pull-remaining));
    }
  }

  timeline.addEventListener("wheel",event=>{
    if (event.ctrlKey || Math.abs(event.deltaY)<=Math.abs(event.deltaX)) return;
    if (event.deltaY>0) {
      topReached = false;
      return;
    }
    const units = event.deltaMode===1 ? 16 : event.deltaMode===2 ? timeline.clientHeight : 1;
    scrollAtTop(-event.deltaY*units,event);
  },{passive:false});

  timeline.addEventListener("touchstart",event=>{
    const point = event.touches[0];
    touch = event.touches.length===1
      ? {x:point.clientX,y:point.clientY,lastY:point.clientY}
      : null;
  },{passive:true});
  timeline.addEventListener("touchmove",event=>{
    if (!touch || event.touches.length!==1) return;
    const point = event.touches[0];
    const distance = point.clientY-touch.y;
    const delta = point.clientY-touch.lastY;
    touch.lastY = point.clientY;
    if (Math.abs(distance)<=Math.abs(point.clientX-touch.x)) return;
    if (delta===0 || !event.cancelable) return;
    if (delta<0 || timeline.scrollTop>delta+0.5) {
      event.preventDefault();
      timeline.scrollTop -= delta;
      topReached = false;
      return;
    }
    scrollAtTop(delta,event);
  },{passive:false});
  timeline.addEventListener("scroll",()=>{
    if (!atTop()) topReached = false;
  },{passive:true});
  function finishTouch() { touch = null; }
  timeline.addEventListener("touchend",finishTouch,{passive:true});
  timeline.addEventListener("touchcancel",finishTouch,{passive:true});
}
function render(timelineMove) {
  $("#breadcrumb").textContent = "Termline / " + t(view);
  $("#storage-status").textContent = storageAvailable ? t("localOnly") : t("storageUnavailable");
  for (const nav of all("[data-view]")) {
    if (nav.dataset.view === view) nav.setAttribute("aria-current","page"); else nav.removeAttribute("aria-current");
  }
  const future = $("#future-items",content);
  if (future) futureExpanded = future.open;
  const previous = $(".timeline-scroll",content);
  const previousTop = previous?.scrollTop, previousLeft = $(".timeline-viewport",content)?.scrollLeft;
  const previousHeading = timelineMove ? $(".timeline-controls",content) : null;
  const headingTop = previousHeading?.getBoundingClientRect().top;
  const previousAllDayHeight = timelineMove ? $(".timeline-all-day",content)?.offsetHeight ?? 0 : 0;
  content.style.paddingBottom = "";
  content.innerHTML = ({week:weekView,month:monthView,settings:settingsView})[view]();
  const timeline = $(".timeline-scroll",content);
  if (timeline) {
    const sameView = previous?.dataset.weekScroll===timeline.dataset.weekScroll;
    const firstTimedItem = sameView && previous.dataset.hasTimed==="false" && timeline.dataset.hasTimed==="true";
    if (previousHeading) {
      const allDayHeight = $(".timeline-all-day",content)?.offsetHeight ?? 0;
      timeline.scrollTop = previousTop + allDayHeight - previousAllDayHeight;
    } else {
      timeline.scrollTop = sameView && !firstTimedItem ? previousTop : Number(timeline.dataset.startScroll);
    }
    if (sameView || previousHeading) $(".timeline-viewport",content).scrollLeft = previousLeft;
    enableTimelineOverscroll(timeline);
  }
  if (previousHeading) {
    const heading = $(".timeline-controls",content);
    const targetY = window.scrollY + heading.getBoundingClientRect().top - headingTop;
    const maxY = document.scrollingElement.scrollHeight - document.scrollingElement.clientHeight;
    if (targetY > maxY) content.style.paddingBottom = Math.ceil(targetY - maxY) + "px";
    window.scrollTo({top:targetY,behavior:"instant"});
    $(`[data-move="${timelineMove}"]`,heading).focus({preventScroll:true});
  }
}
function showEventFields() {
  const isEvent = form.elements.itemType.value==="event";
  $("#event-fields").hidden = !isEvent;
  $("#duration-field").hidden = Boolean(currentEdit?.allDay);
  form.elements.duration.disabled = !isEvent || Boolean(currentEdit?.allDay);
}
function openEditor(item, date) {
  currentEdit = item;
  form.reset();
  $("#form-error").textContent = "";
  $("#edit-heading").textContent = item ? t("edit") : t("add");
  const imported = item?.source === "canvas";
  $("#import-help").hidden = !imported;
  $("#remove").hidden = !item || imported;
  form.elements.title.readOnly = Boolean(imported);
  form.elements.date.readOnly = Boolean(imported);
  form.elements.time.readOnly = Boolean(imported || item?.allDay);
  const d = date ? localDate(date) : new Date();
  d.setHours(23,59,0,0);
  form.elements.title.value = item?.title || "";
  form.elements.itemType.value = item && item.kind!=="ddl" ? "event" : "ddl";
  form.elements.eventKind.value = item?.kind && item.kind!=="ddl" ? item.kind : "event";
  form.elements.duration.value = item?.duration || "";
  showEventFields();
  const start = item ? eventDate(item) : d;
  form.elements.date.value = dayKey(start);
  form.elements.time.value = item?.allDay ? t("allDay") : clock.format(start);
  form.elements.course.value = item?.course || "";
  form.elements.note.value = item?.note || "";
  form.elements.course.readOnly = Boolean(imported);
  const reminders = item?.reminders || [];
  const offsets = $("#existing-offsets");
  offsets.replaceChildren();
  const presets = all("[name=lead]",form);
  for (const box of presets) box.checked = reminders.includes(Number(box.value));
  for (const lead of reminders.filter(lead=>!presets.some(box=>Number(box.value)===lead))) {
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.name = "lead";
    checkbox.value = lead;
    checkbox.checked = true;
    const label = document.createElement("label");
    label.append(checkbox,t("legacyLead",lead));
    offsets.append(label);
  }
  const custom = item?.reminderAt ? new Date(item.reminderAt) : null;
  form.elements.reminderDate.value = custom ? dayKey(custom) : "";
  form.elements.reminderTime.value = custom ? clock.format(custom) : "";
  editor.showModal();
}
async function action(button, fn) {
  button.disabled = true;
  try { await fn(); } catch(e) { toast(e.message); } finally { button.disabled = false; }
}
$("#add").onclick = () => openEditor(null,view==="month"?selected:null);
$("#close").onclick = () => editor.close();
$("#remove").onclick = e => {
  if (confirm(t("confirmDelete"))) action(e.currentTarget, async()=>{
    apply(removeItem(currentEdit.id)); editor.close(); toast(t("deleted"));
  });
};
form.elements.itemType.onchange = showEventFields;
form.onsubmit = async e => {
  e.preventDefault();
  const button = e.submitter;
  button.disabled = true;
  const fields = new FormData(form);
  try {
    const reminderDate = fields.get("reminderDate");
    const reminderTime = fields.get("reminderTime").trim();
    if (Boolean(reminderDate)!==Boolean(reminderTime)) throw Error(t("incompleteReminder"));
    const reminderAt = reminderDate ? enteredDateTime(reminderDate,reminderTime) : "";
    const date = fields.get("date");
    const at = currentEdit?.source === "canvas" ? currentEdit.at
      : currentEdit?.allDay ? date : enteredDateTime(date,fields.get("time"));
    const body = {
      title:fields.get("title"),kind:fields.get("itemType")==="ddl" ? "ddl" : fields.get("eventKind"),course:fields.get("course"),note:fields.get("note"),
      at,duration:Number(fields.get("duration")),reminderAt,reminders:fields.getAll("lead").map(Number)
    };
    apply(saveItem(currentEdit?.id,body));
    editor.close(); toast(t("saved"));
  } catch (error) { $("#form-error").textContent = error.message; }
  finally { button.disabled = false; }
};
document.addEventListener("click", async e => {
  const b = e.target.closest("button");
  if (!b) return;
  const d = b.dataset;
  if (d.view) { view = d.view; render(); return; }
  if (d.filter) { filter = d.filter; render(); }
  if (d.move) {
    if (view === "week") week+=Number(d.move);
    else { month = new Date(month.getFullYear(),month.getMonth()+Number(d.move),1); selected = dayKey(month); }
    render(b.closest(".timeline-controls") ? d.move : undefined);
  }
  if ("reset" in d) { week=0; month=new Date(); selected=dayKey(month); render(); }
  if (d.day) { selected=d.day; if (localDate(selected).getMonth()!==month.getMonth()) month=localDate(selected); render(); }
  if ("addDay" in d) openEditor(null,selected);
  if (d.edit) openEditor(state.items.find(i=>i.id===d.edit));
  if (d.done) action(b,async()=>{
    const item = state.items.find(i=>i.id===d.done);
    if (!item) return;
    apply(setCompleted(d.done,!item.done));
    toast(item.done?t("restored"):t("completedToast"));
  });
  if ("notifications" in d || "testNotification" in d) action(b,async()=>{
    if (!("Notification" in window)) throw Error(t("notificationUnsupported"));
    const permission = await Notification.requestPermission();
    if (permission !== "granted") { toast(t("notificationDenied")); return; }
    if ("testNotification" in d) {
      await showDesktopNotification(t("testNotificationBody"));
      toast(t("testNotificationSent"));
    } else toast(t("notificationGranted"));
    reminders();
  });
  if ("export" in d || "exportSchedule" in d) {
    const url = URL.createObjectURL(new Blob([calendarFile(state.items,{includeCompleted:"exportSchedule" in d})],{type:"text/calendar;charset=utf-8"}));
    const link = document.createElement("a");
    link.href = url;
    link.download = "termline.ics";
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
});
document.addEventListener("submit", e=>{
  const isCanvas = e.target.id === "canvas-form";
  if (!isCanvas && e.target.id !== "schedule-form") return;
  e.preventDefault();
  const file = e.target.elements.calendar.files[0];
  action(e.submitter,async()=>{
    if (!file?.size || file.size>4000000) throw Error(t(isCanvas?"fileSize":"invalidSchedule"));
    const text = await file.text();
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (isCanvas) {
      apply(importCanvas(text,timezone));
      toast(t("imported"));
    } else {
      const {planner,added} = importSchedule(text,timezone);
      apply(planner);
      toast(t("importedEvents",added));
    }
  });
});
const service = "serviceWorker" in navigator ? navigator.serviceWorker.register("./sw.js").catch(()=>null) : null;
async function showDesktopNotification(message, tag) {
  const icon = new URL("./icon-192.png",import.meta.url).href;
  const registration = await service;
  try {
    if (registration?.active) await registration.showNotification("Termline",{body:message,tag,icon});
    else new Notification("Termline",{body:message,tag,icon});
  } catch {
    throw Error(t("notificationFailed"));
  }
}
const shownInPage = new Set(), sentToDesktop = new Set();
const reminderBanner = $("#reminder-banner");
let reminderTimer;
$("#dismiss-reminder").onclick = () => {
  reminderBanner.hidden = true;
  $("#reminder-message").replaceChildren();
};
function reminders() {
  clearTimeout(reminderTimer);
  if (!storageAvailable) return;
  const now = Date.now();
  let nextReminder = Infinity;
  const desktopAllowed = "Notification" in window && Notification.permission==="granted";
  for (const item of state.items) {
    if (item.done) continue;
    for (const time of reminderTimes(item)) {
      if (time > now) {
        nextReminder = Math.min(nextReminder,time);
        continue;
      }
      if (now-time > 10*60000) continue;
      const key = "reminder:"+item.id+":"+time;
      const label = time===due(item) ? "dueNow" : time===Date.parse(item.reminderAt) ? "customReminderDue" : "dueSoon";
      const message = item.title+" · "+t(label);
      if (!shownInPage.has(key)) {
        shownInPage.add(key);
        const entry = document.createElement("div");
        entry.textContent = message;
        $("#reminder-message").append(entry);
        reminderBanner.hidden = false;
      }
      if (desktopAllowed && !sentToDesktop.has(key)) {
        sentToDesktop.add(key);
        showDesktopNotification(message,key).catch(()=>toast(t("notificationFailed")));
      }
    }
  }
  if (Number.isFinite(nextReminder)) {
    reminderTimer = setTimeout(reminders, Math.max(0, Math.min(25000,nextReminder-Date.now())));
  }
}
function closeLanguageMenu() {
  languagePicker.open = false;
  languageTrigger.focus();
}
for (const button of languageOptions) {
  button.onclick = () => {
    if (button.getAttribute("aria-pressed") !== "true") {
      setLanguage(button.dataset.language);
      localizePage();
      $("#toast").hidden = true;
      render();
    }
    closeLanguageMenu();
  };
}
languagePicker.addEventListener("keydown",event=>{
  if (event.key === "Escape" && languagePicker.open) {
    event.preventDefault();
    closeLanguageMenu();
  }
});
document.addEventListener("click",event=>{
  if (languagePicker.open && !languagePicker.contains(event.target)) languagePicker.open = false;
});
localizePage();
refresh();
window.addEventListener("storage",event=>{ if (event.key===storageKey && !editor.open) refresh(); });
document.addEventListener("visibilitychange",()=>{
  if (!document.hidden) {
    if (!editor.open) refresh();
    else reminders();
  }
});
window.addEventListener("focus",reminders);
