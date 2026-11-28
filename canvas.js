import { t } from "./i18n.js";
const decodeText = value => value.replace(/\\([nN,;\\])/g, (_,c) => /n/i.test(c) ? "\n" : c);
function isoTime(value, timeZone) {
  const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z)?)?$/.exec(value);
  if (!m) return null;
  const [,y,mo,d,h,min,s,z] = m;
  const day = y+"-"+mo+"-"+d;
  const candidate = day+"T"+(h||"00")+":"+(min||"00")+":"+(s||"00")+"Z";
  const wanted = Date.parse(candidate);
  if (!Number.isFinite(wanted) || new Date(wanted).toISOString().slice(0,10) !== day) return null;
  if (!h) return {at:day,allDay:1};
  if (z) return {at:new Date(wanted).toISOString(),allDay:0};
  const fmt = new Intl.DateTimeFormat("en-CA",{timeZone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
  let guess = wanted;
  for (let i=0;i<2;i++) {
    const p = Object.fromEntries(fmt.formatToParts(new Date(guess)).map(p=>[p.type,p.value]));
    guess += wanted-Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`);
  }
  return {at:new Date(guess).toISOString(),allDay:0};
}
export function parseFeed(text,tz) {
  if (!/^BEGIN:VCALENDAR\s*$/m.test(text) || !/^END:VCALENDAR\s*$/m.test(text)) throw Error(t("invalidCalendar"));
  const events = new Map();
  let event, alarm = false, unrecognized = 0, seen = 0;
  for (const line of text.replace(/\r?\n[ \t]/g,"").split(/\r?\n/)) {
    if (line === "BEGIN:VEVENT") { event = {}; alarm = false; continue; }
    if (!event) continue;
    if (line === "BEGIN:VALARM") { alarm = true; continue; }
    if (line === "END:VALARM") { alarm = false; continue; }
    if (line === "END:VEVENT") {
      seen++;
      const uid = event.UID?.value;
      const location = event.URL?.value || "";
      const assignment = /\bassignment[s]?[-_:\d]/i.test(uid || "") || /\/assignments\/\d+/i.test(location) || /(^|,)assignment(s)?(,|$)/i.test(event.CATEGORIES?.value||"");
      if (uid && assignment && event.SUMMARY && event.DTSTART && event.STATUS?.value !== "CANCELLED") {
        let date;
        try { date = isoTime(event.DTSTART.value,event.DTSTART.zone || tz); } catch { date = isoTime(event.DTSTART.value,tz); }
        if (date) {
          const summary = decodeText(event.SUMMARY.value);
          const suffix = /^(.*) \[([^\]]+)\]$/.exec(summary);
          events.set(uid,{id:"canvas:"+uid,title:(suffix?.[1]||summary).slice(0,160),course:(suffix?.[2]||"").slice(0,120),...date});
        }
      } else if (!uid || !/event[-_:\d]/i.test(uid)) unrecognized++;
      event = null;
      continue;
    }
    if (alarm) continue;
    const match = /^([A-Z-]+)((?:;[^:]*)?):(.*)$/i.exec(line);
    if (!match) continue;
    const [,key,params,value] = match;
    event[key.toUpperCase()] = {value,zone:/;TZID="?([^;"]+)"?/i.exec(params)?.[1]};
  }
  if (seen && unrecognized === seen) throw Error(t("unknownCalendar"));
  return [...events.values()];
}
