// ics/create@1: a calendar file (.ics, RFC 5545) with the events given, to send in an e-mail or to serve as a calendar
// people subscribe to. Pure: the same input at the same time makes the same file.
type Person = { email: string; name?: string };
type Event = {
  uid: string; title: string; start: string; end?: string; timezone?: string; description?: string; location?: string; url?: string;
  organizer?: Person; attendees?: Person[]; recurrence?: string; excluded?: string[]; alertMinutes?: number; status?: "confirmed" | "tentative" | "cancelled"; sequence?: number;
};
type Input = { events: Event[]; name?: string; method?: "PUBLISH" | "REQUEST" | "CANCEL" };
type Output = { text: string; contentBase64: string; contentType: string };

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });
const pad = (n: number, to = 2) => String(n).padStart(to, "0");

// No text a person gave can start a line of its own.
const escaped = (text: string) => text.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").replace(/[\\;,]/g, "\\$&").replaceAll("\n", "\\n");
const quoted = (text: string) => `"${text.replace(/[\u0000-\u001f\u007f"]/g, " ").trim()}"`;

// Lines hold 75 bytes; a longer one goes on in the next, after a space, never cutting a character in two.
function fold(line: string): string {
  if (Buffer.byteLength(line) <= 75) return line;
  const out: string[] = [];
  let [piece, size] = ["", 0];
  for (const c of line) {
    const more = Buffer.byteLength(c);
    if (size + more > 75) {
      out.push(piece);
      [piece, size] = [" ", 1];
    }
    piece += c;
    size += more;
  }
  return [...out, piece].join("\r\n");
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;
function msOf(value: string, day: boolean, what: string): number {
  const ms = (day ? DAY : TIME).test(value) ? Date.parse(value) : NaN;
  if (Number.isNaN(ms)) throw fail("invalid_input", `${what} must be ${day ? "a day, as 2026-12-31, like the start" : "a time with its offset, as 2026-12-31T09:00:00-03:00"}`);
  return ms;
}
const stamp = (ms: number, day = false) => new Date(ms).toISOString().replace(/[-:]/g, "").slice(0, day ? 8 : 15) + (day ? "" : "Z");

function clockOf(zone: string) {
  try {
    const clock = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
    return (at: number) => {
      const p = Object.fromEntries(clock.formatToParts(at).map((x) => [x.type, x.value])) as Record<string, string>;
      return Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!, +p.second!) - Math.floor(at / 1000) * 1000;
    };
  } catch {
    throw fail("invalid_input", `there is no time zone "${zone}"`);
  }
}
const local = (ms: number) => stamp(ms).slice(0, -1);
const offset = (ms: number) => `${ms < 0 ? "-" : "+"}${pad(Math.floor(Math.abs(ms) / 3_600_000))}${pad(Math.floor(Math.abs(ms) / 60_000) % 60)}`;

// A zone's clock changes from its first event to YEARS years after its last, each written out: what a program that does
// not know the name needs.
const YEARS = 10;
const HALF_MONTH = 15 * 86_400_000;
function zoneLines(zone: string, [from, to]: [number, number]): string[] {
  const ahead = clockOf(zone);
  const start = Date.UTC(new Date(from).getUTCFullYear() - 1, 0, 1);
  const end = Date.UTC(new Date(to).getUTCFullYear() + YEARS + 1, 0, 1);
  if (end - start > 100 * 366 * 86_400_000) throw fail("invalid_input", `the events in ${zone} are over 80 years apart`);
  const changes = [{ at: start, before: ahead(start), after: ahead(start) }];
  for (let at = start; at < end; at += HALF_MONTH) {
    let [low, high] = [at, at + HALF_MONTH];
    const [before, after] = [ahead(low), ahead(high)];
    if (before === after) continue;
    while (high - low > 1000) {
      const middle = Math.floor((low + high) / 2000) * 1000;
      if (ahead(middle) === before) low = middle;
      else high = middle;
    }
    changes.push({ at: high, before, after });
  }
  const least = Math.min(...changes.map((c) => c.after));
  return ["BEGIN:VTIMEZONE", `TZID:${zone}`, ...changes.flatMap(({ at, before, after }) => {
    const kind = after > least ? "DAYLIGHT" : "STANDARD";
    return [`BEGIN:${kind}`, `DTSTART:${local(at + before)}`, `TZOFFSETFROM:${offset(before)}`, `TZOFFSETTO:${offset(after)}`, `END:${kind}`];
  }), "END:VTIMEZONE"];
}

const person = (kind: string, p: Person, more = "") => `${kind}${p.name ? `;CN=${quoted(p.name)}` : ""}${more}:mailto:${p.email}`;

function eventLines(e: Event, now: number, method: string): string[] {
  const day = DAY.test(e.start);
  const start = msOf(e.start, day, `the start of "${e.uid}"`);
  const end = e.end === undefined ? undefined : msOf(e.end, day, `the end of "${e.uid}"`);
  if (end !== undefined && (day ? end <= start : end < start)) throw fail("invalid_input", `"${e.uid}" ends before it starts${day ? " (the end is the day after the last one)" : ""}`);
  // In UTC it is the same instant everywhere; an event that repeats needs its zone, to stay at the same hour when clocks change.
  const zone = day ? undefined : e.timezone;
  const ahead = zone ? clockOf(zone) : null;
  const time = (name: string, ms: number) => (day ? `${name};VALUE=DATE:${stamp(ms, true)}` : ahead ? `${name};TZID=${zone}:${local(ms + ahead(ms))}` : `${name}:${stamp(ms)}`);
  if (e.recurrence && !day && !zone) throw fail("invalid_input", `"${e.uid}" repeats: give its timezone, so it stays at the same hour when clocks change`);
  return [
    "BEGIN:VEVENT", `UID:${escaped(e.uid)}`, `DTSTAMP:${stamp(now)}`, time("DTSTART", start), ...(end === undefined ? [] : [time("DTEND", end)]),
    `SUMMARY:${escaped(e.title)}`, ...(e.description ? [`DESCRIPTION:${escaped(e.description)}`] : []), ...(e.location ? [`LOCATION:${escaped(e.location)}`] : []), ...(e.url ? [`URL:${e.url}`] : []),
    `STATUS:${(method === "CANCEL" ? "cancelled" : e.status ?? "confirmed").toUpperCase()}`, `SEQUENCE:${e.sequence ?? 0}`,
    ...(e.recurrence ? [`RRULE:${e.recurrence}`] : []), ...(e.excluded ?? []).map((x) => time("EXDATE", msOf(x, day, `an excluded time of "${e.uid}"`))),
    ...(e.organizer ? [person("ORGANIZER", e.organizer)] : []), ...(e.attendees ?? []).map((p) => person("ATTENDEE", p, method === "REQUEST" ? ";ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE" : "")),
    ...(e.alertMinutes === undefined ? [] : ["BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${escaped(e.title)}`, `TRIGGER:-PT${e.alertMinutes}M`, "END:VALARM"]),
    "END:VEVENT",
  ];
}

export default async function execute(input: Input, ctx?: { now?: number }): Promise<Output> {
  const now = ctx?.now ?? Date.now();
  const method = input.method ?? "PUBLISH";
  if (method !== "PUBLISH" && input.events.some((e) => !e.organizer)) throw fail("invalid_input", `a ${method} needs each event's organizer: the answers go to them`);
  const zones = new Map<string, [number, number]>(); // each with its earliest and latest event
  for (const e of input.events) {
    if (!e.timezone || DAY.test(e.start)) continue;
    const at = msOf(e.start, false, `the start of "${e.uid}"`);
    const [from, to] = zones.get(e.timezone) ?? [at, at];
    zones.set(e.timezone, [Math.min(from, at), Math.max(to, at)]);
  }
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//BLOK//ics/create//EN", "CALSCALE:GREGORIAN", `METHOD:${method}`,
    ...(input.name ? [`X-WR-CALNAME:${escaped(input.name)}`] : []),
    ...[...zones].flatMap(([zone, span]) => zoneLines(zone, span)),
    ...input.events.flatMap((e) => eventLines(e, now, method)),
    "END:VCALENDAR", "",
  ];
  const text = lines.map(fold).join("\r\n");
  return { text, contentBase64: Buffer.from(text).toString("base64"), contentType: `text/calendar; charset=utf-8; method=${method}` };
}
