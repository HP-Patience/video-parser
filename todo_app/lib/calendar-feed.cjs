'use strict';

const stamp = (date) => date.toISOString().replace(/[-:]|\.\d{3}/g, '');
const day = (date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((n) => String(n).padStart(2, '0')).join('');
const text = (value) => String(value).replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/([;,])/g, '\\$1');

function fold(line) {
  let bytes = 0;
  let output = '';
  for (const char of line) {
    const size = Buffer.byteLength(char);
    if (bytes + size > 75) {
      output += '\r\n ';
      bytes = 1;
    }
    output += char;
    bytes += size;
  }
  return output;
}

function calendarFeed(tasks, now = new Date()) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Dida Personal//Local Calendar//ZH'];
  for (const task of tasks) {
    if (!task.dueDate || task.deleted || task.parentId || !String(task.title || '').trim()) continue;
    const start = new Date(task.dueDate);
    if (!Number.isFinite(start.getTime())) continue;
    const end = new Date(start);
    if (task.allDay) end.setDate(end.getDate() + 1);
    else end.setTime(end.getTime() + 3600000);
    if (!Number.isFinite(end.getTime())) continue;
    lines.push('BEGIN:VEVENT', `UID:${text(task.id)}@dida-personal`, `DTSTAMP:${stamp(now)}`,
      task.allDay ? `DTSTART;VALUE=DATE:${day(start)}` : `DTSTART:${stamp(start)}`,
      task.allDay ? `DTEND;VALUE=DATE:${day(end)}` : `DTEND:${stamp(end)}`,
      `SUMMARY:${text(task.title)}`, 'END:VEVENT');
  }
  return lines.map(fold).concat('END:VCALENDAR', '').join('\r\n');
}

module.exports = { calendarFeed };
