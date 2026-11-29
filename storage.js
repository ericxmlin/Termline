import { t } from "./i18n.js";
import { parseFeed, parseEvents } from "./canvas.js";

const folder = new URL("./", import.meta.url).pathname;
export const storageKey = "campus-week:desktop:" + folder;
export const kinds = ["ddl","exam","study","research","event"];
const maxReminderMinutes = 365*24*60;
export function itemEnd(item) {
  if (item.kind === "ddl" || item.allDay || !Number.isSafeInteger(item.duration) || item.duration<=0) return null;
  const end = new Date(Date.parse(item.at)+item.duration*60000);
  return Number.isFinite(end.getTime()) ? end : null;
}
const validReminder = minutes => Number.isSafeInteger(minutes) && minutes>=0 && minutes<=maxReminderMinutes;
const clean = (value, length) => typeof value === "string" ? value.trim().slice(0,length) : "";
const empty = () => ({items:[],lastImport:null});

export function readPlanner(storage = localStorage) {
  const raw = storage.getItem(storageKey);
  if (raw === null) return empty();
  const data = JSON.parse(raw);
  if (!data || !Array.isArray(data.items)) throw Error(t("invalidStorage"));
  return data;
}
function updatePlanner(update, storage) {
  const data = update(readPlanner(storage));
  try { storage.setItem(storageKey, JSON.stringify(data)); }
  catch { throw Error(t("cannotSave")); }
  return data;
}
export function saveItem(id, input, storage = localStorage) {
  return updatePlanner(data=>{
    const previous = id ? data.items.find(item=>item.id === id) : null;
    if (id && !previous) throw Error(t("missingItem"));
    const inherited = previous?.source === "canvas";
    const title = inherited ? previous.title : clean(input.title,160);
    const at = inherited ? previous.at : input.at;
    if (!title || !kinds.includes(input.kind) || !Number.isFinite(Date.parse(at))) throw Error(t("missingFields"));
    const reminderAt = input.reminderAt ?? previous?.reminderAt;
    if (reminderAt && !Number.isFinite(Date.parse(reminderAt))) throw Error(t("invalidTime"));
    const item = {
      id: id || crypto.randomUUID(), title, at, kind:input.kind,
      allDay:previous?.allDay || false, done:previous?.done || false,
      course:inherited ? previous.course : clean(input.course,120),
      note:clean(input.note,600), reminders:[...new Set(input.reminders.filter(validReminder))],
      source:previous?.source || "manual",
      ...(reminderAt ? {reminderAt:new Date(reminderAt).toISOString()} : {})
    };
    const duration = input.duration ?? previous?.duration;
    if (item.kind!=="ddl" && !item.allDay && duration !== undefined && duration !== 0) {
      item.duration = duration;
      if (!itemEnd(item)) throw Error(t("invalidDuration"));
    }
    return {...data,items:id ? data.items.map(i=>i.id===id?item:i) : [...data.items,item]};
  },storage);
}
export function setCompleted(id, done, storage = localStorage) {
  return updatePlanner(data=>({...data,items:data.items.map(item=>item.id===id?{...item,done}:item)}),storage);
}
export function removeItem(id,storage = localStorage) {
  return updatePlanner(data=>({...data,items:data.items.filter(item=>item.id!==id || item.source==="canvas")}),storage);
}
export function importCanvas(text, timezone, storage = localStorage) {
  const events = parseFeed(text,timezone);
  if (!events.length) throw Error(t("noAssignments"));
  return updatePlanner(data=>{
    const items = new Map(data.items.map(item=>[item.id,item]));
    for (const event of events) {
      const current = items.get(event.id);
      items.set(event.id,{
        kind:"ddl",note:"",reminders:[],done:false,...current,...event,
        allDay:Boolean(event.allDay),source:"canvas"
      });
    }
    return {items:[...items.values()],lastImport:new Date().toISOString()};
  },storage);
}

export function importSchedule(text, timezone, storage = localStorage) {
  const events = parseEvents(text,timezone);
  if (!events.length) throw Error(t("noScheduleEvents"));
  let added = 0;
  const planner = updatePlanner(data=>{
    const items = new Map(data.items.map(item=>[item.id,item]));
    for (const event of events) {
      if (items.has(event.id)) continue;
      const {duration,...fields} = event;
      const item = {
        ...fields, kind:kinds.includes(event.kind) ? event.kind : "event",
        allDay:Boolean(event.allDay), reminders:[...new Set(event.reminders.filter(validReminder))]
      };
      if (itemEnd({...item,duration})) item.duration = duration;
      items.set(event.id,item);
      added++;
    }
    return {...data,items:[...items.values()]};
  },storage);
  return {planner,added};
}
