import { parseFeed } from "./canvas.js";

const folder = new URL("./", import.meta.url).pathname;
export const storageKey = "campus-week:desktop:" + folder;
const types = new Set(["ddl","exam","event"]);
const reminderChoices = new Set([0,15,60,1440,10080]);
const clean = (value, length) => typeof value === "string" ? value.trim().slice(0,length) : "";
const empty = () => ({items:[],lastImport:null});

export function readPlanner(storage = localStorage) {
  const raw = storage.getItem(storageKey);
  if (raw === null) return empty();
  const data = JSON.parse(raw);
  if (!data || !Array.isArray(data.items)) throw Error("无法读取已保存的事项。");
  return data;
}
function updatePlanner(update, storage) {
  const data = update(readPlanner(storage));
  try { storage.setItem(storageKey, JSON.stringify(data)); }
  catch { throw Error("无法保存。请检查浏览器是否允许此网站保存数据。"); }
  return data;
}
export function saveItem(id, input, storage = localStorage) {
  return updatePlanner(data=>{
    const previous = id ? data.items.find(item=>item.id === id) : null;
    if (id && !previous) throw Error("这条事项已不存在，请刷新后再试。");
    const inherited = previous?.source === "canvas";
    const title = inherited ? previous.title : clean(input.title,160);
    const at = inherited ? previous.at : input.at;
    if (!title || !types.has(input.kind) || !Number.isFinite(Date.parse(at))) throw Error("请填写事项名称、分类和日期。");
    const item = {
      id: id || crypto.randomUUID(), title, at, kind:input.kind,
      allDay:previous?.allDay || false, done:previous?.done || false,
      course:inherited ? previous.course : clean(input.course,120),
      note:clean(input.note,600), reminders:[...new Set(input.reminders.filter(i=>reminderChoices.has(i)))],
      source:previous?.source || "manual"
    };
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
  if (!events.length) throw Error("文件里没有可识别的 Canvas 作业。");
  return updatePlanner(data=>{
    const items = new Map(data.items.map(item=>[item.id,item]));
    for (const event of events) {
      const current = items.get(event.id);
      items.set(event.id,{
        kind:"ddl",note:"",reminders:[1440],done:false,...current,...event,
        allDay:Boolean(event.allDay),source:"canvas"
      });
    }
    return {items:[...items.values()],lastImport:new Date().toISOString()};
  },storage);
}
