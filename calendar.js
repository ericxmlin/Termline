const escapeIcs = value => value.replace(/\\/g,"\\\\").replace(/\r?\n/g,"\\n").replace(/[,;]/g,char=>"\\"+char);
const stamp = i => new Date(i).toISOString().replace(/[-:]/g,"").replace(/\.\d{3}Z$/,"Z");
export function calendarFile(items) {
  const now = stamp(Date.now()), lines = ["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Termline//Planner//ZH","CALSCALE:GREGORIAN","X-WR-CALNAME:Termline"];
  for (const i of items.filter(i=>!i.done)) {
    const summary=escapeIcs(i.title);
    lines.push("BEGIN:VEVENT","UID:"+encodeURIComponent(i.id)+"@campus-week","DTSTAMP:"+now,i.allDay ? "DTSTART;VALUE=DATE:"+i.at.replace(/-/g,"") : "DTSTART:"+stamp(i.at),"SUMMARY:"+summary);
    if (i.note || i.course) lines.push("DESCRIPTION:"+escapeIcs([i.course,i.note].filter(Boolean).join("\n")));
    for (const lead of i.reminders) lines.push("BEGIN:VALARM","TRIGGER:"+(lead ? "-PT"+lead+"M" : "PT0M"),"ACTION:DISPLAY","DESCRIPTION:"+summary,"END:VALARM");
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR","");
  const enc = new TextEncoder();
  const folded = lines.map(line=>{
    let out="", len=0;
    for (const c of line) {
      const bytes=enc.encode(c).length;
      if (len+bytes>75) {out+="\r\n ";len=1;}
      out+=c;len+=bytes;
    }
    return out;
  });
  return folded.join("\r\n");
}
