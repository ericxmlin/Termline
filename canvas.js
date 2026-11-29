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
  return parseEvents(text,tz,true);
}

function durationMinutes(value) {
  const m = /^(-)?P(?:(\d+)W|(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?)$/i.exec(value);
  if (!m || !m.slice(2).some(Boolean)) return null;
  const minutes = Number(m[2]||0)*10080+Number(m[3]||0)*1440+Number(m[4]||0)*60+Number(m[5]||0)+Math.ceil(Number(m[6]||0)/60);
  return m[1] ? -minutes : minutes;
}
function alarmMinutes(trigger) {
  if (!trigger || /;RELATED=END(?:;|$)/i.test(trigger.params)) return null;
  const minutes = durationMinutes(trigger.value);
  return minutes!==null && minutes<=0 ? Math.abs(minutes) : null;
}
function calendarTime(property,tz) {
  if (!property) return null;
  try { return isoTime(property.value,property.zone || tz); } catch { return isoTime(property.value,tz); }
}

export function parseEvents(text,tz,canvasOnly=false) {
  if (!/^BEGIN:VCALENDAR\s*$/m.test(text) || !/^END:VCALENDAR\s*$/m.test(text)) throw Error(t(canvasOnly ? "invalidCalendar" : "invalidSchedule"));
  const events = new Map();
  let event, alarm, unrecognized = 0, seen = 0;
  for (const line of text.replace(/\r?\n[ \t]/g,"").split(/\r?\n/)) {
    if (line === "BEGIN:VEVENT") { event = {reminders:[]}; alarm = null; continue; }
    if (!event) continue;
    if (line === "BEGIN:VALARM") { alarm = {}; continue; }
    if (line === "END:VALARM") {
      const trigger = alarm?.TRIGGER;
      const minutes = alarmMinutes(trigger);
      if (minutes!==null) event.reminders.push(minutes);
      else if (!event.reminderAt && trigger?.value.endsWith("Z")) event.reminderAt = isoTime(trigger.value,tz)?.at;
      alarm = null;
      continue;
    }
    if (line === "END:VEVENT") {
      seen++;
      const uid = event.UID?.value;
      const location = event.URL?.value || "";
      const assignment = /\bassignment[s]?[-_:\d]/i.test(uid || "") || /\/assignments\/\d+/i.test(location) || /(^|,)assignment(s)?(,|$)/i.test(event.CATEGORIES?.value||"");
      if (uid && (!canvasOnly || assignment) && event.SUMMARY && event.DTSTART && event.STATUS?.value !== "CANCELLED" && !event["RECURRENCE-ID"]) {
        const date = calendarTime(event.DTSTART,tz);
        if (date) {
          const summary = decodeText(event.SUMMARY.value);
          const suffix = /^(.*) \[([^\]]+)\]$/.exec(summary);
          if (canvasOnly) {
            events.set(uid,{id:"canvas:"+uid,title:(suffix?.[1]||summary).slice(0,160),course:(suffix?.[2]||"").slice(0,120),...date});
          } else {
            const metadata = event["X-TERMLINE-ID"]?.value;
            const title = summary.trim().slice(0,160);
            if (!title) { event = null; continue; }
            const savedReminder = metadata && event["X-TERMLINE-REMINDER-AT"]?.value;
            const reminderAt = savedReminder?.endsWith("Z") ? isoTime(savedReminder,tz)?.at : event.reminderAt;
            const end = calendarTime(event.DTEND,event.DTSTART.zone || tz);
            const duration = end && !end.allDay
              ? Math.round((Date.parse(end.at)-Date.parse(date.at))/60000)
              : durationMinutes(event.DURATION?.value);
            events.set(uid,{
              id:metadata ? decodeText(metadata) : "ics:"+uid,
              title, course:decodeText(event["X-TERMLINE-COURSE"]?.value||"").slice(0,120),
              note:decodeText(event["X-TERMLINE-NOTE"]?.value ?? event.DESCRIPTION?.value ?? "").slice(0,600),
              kind:event["X-TERMLINE-KIND"]?.value,
              source:metadata && event["X-TERMLINE-SOURCE"]?.value==="canvas" && metadata.startsWith("canvas:") ? "canvas" : "manual",
              done:event["X-TERMLINE-DONE"]?.value==="1",
              reminders:metadata && event["X-TERMLINE-REMINDERS"] ? event["X-TERMLINE-REMINDERS"].value.split(",").filter(Boolean).map(Number) : event.reminders,
              ...date, ...(reminderAt ? {reminderAt} : {}), ...(!date.allDay && duration>0 ? {duration} : {})
            });
          }
        }
      } else if (!uid || !/event[-_:\d]/i.test(uid)) unrecognized++;
      event = null;
      continue;
    }
    const match = /^([A-Z-]+)((?:;[^:]*)?):(.*)$/i.exec(line);
    if (!match) continue;
    const [,key,params,value] = match;
    (alarm || event)[key.toUpperCase()] = {value,params,zone:/;TZID="?([^;"]+)"?/i.exec(params)?.[1]};
  }
  if (canvasOnly && seen && unrecognized === seen) throw Error(t("unknownCalendar"));
  return [...events.values()];
}
