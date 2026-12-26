// ics/read@1: the events of a calendar file (.ics, RFC 5545), with every time in UTC. Pure. One pass over the text, and a
// time zone's rules are worked out by arithmetic, never by walking the calendar, so a file made to hang it does not.
type Input = { text?: string; contentBase64?: string; timezone?: string };
type Person = { name: string | null; email: string | null; status: string | null };
type Event = {
  uid: string | null; title: string; description: string | null; location: string | null; url: string | null; status: string | null;
  start: string; end: string | null; allDay: boolean; timezone: string | null; recurrence: string | null; recurrenceId: string | null; excluded: string[];
  organizer: Person | null; attendees: Person[]; sequence: number; updatedAt: string | null;
};
type Output = { name: string | null; method: string | null; events: Event[] };

type Line = { name: string; params: Record<string, string>; value: string };
type Block = { kind: string; lines: Line[]; blocks: Block[] };

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_EVENTS = 5000;
const MAX_ATTENDEES = 1000;
const MAX_EXCLUDED = 10_000; // in the whole file
const MAX_RULES = 300; // of one time zone
const DAY_MS = 86_400_000;
const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

// NAME;PARAM=value;PARAM="a:b":value
function lineOf(text: string): Line | null {
  const params: Record<string, string> = Object.create(null);
  let quoted = false;
  let from = 0;
  let name = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') quoted = !quoted;
    if (quoted || (c !== ";" && c !== ":")) continue;
    const piece = text.slice(from, i);
    if (!name) name = piece.toUpperCase();
    else {
      const eq = piece.indexOf("=");
      if (eq > 0) params[piece.slice(0, eq).toUpperCase()] = piece.slice(eq + 1).replaceAll('"', "");
    }
    from = i + 1;
    if (c === ":") return name ? { name, params, value: text.slice(from) } : null;
  }
  return null;
}

function blocksOf(text: string): Block {
  const root: Block = { kind: "", lines: [], blocks: [] };
  const open = [root];
  // A long line goes on in the next one, which starts with a space.
  for (const raw of text.replace(/\r\n?/g, "\n").replace(/\n[ \t]/g, "").split("\n")) {
    const line = raw && lineOf(raw);
    if (!line) continue;
    if (line.name === "BEGIN") {
      if (open.length > 20) throw fail("invalid_input", "the calendar nests too deep");
      const block = { kind: line.value.trim().toUpperCase(), lines: [], blocks: [] };
      open.at(-1)!.blocks.push(block);
      open.push(block);
    } else if (line.name === "END") {
      if (open.length === 1 || open.pop()!.kind !== line.value.trim().toUpperCase()) throw fail("invalid_input", "the calendar is damaged: an END without its BEGIN");
    } else open.at(-1)!.lines.push(line);
  }
  if (open.length > 1) throw fail("invalid_input", "the calendar is cut: a BEGIN without its END");
  return root;
}

const get = (b: Block, name: string) => b.lines.find((l) => l.name === name);
const plain = (value: string) => value.replace(/\\([nN,;\\])/g, (_, c) => (c === "n" || c === "N" ? "\n" : c));
const textOf = (b: Block, name: string) => {
  const line = get(b, name);
  return line ? plain(line.value).trim() || null : null;
};

const STAMP = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z?))?$/;
type Wall = { ms: number; day: boolean; utc: boolean }; // the clock on the wall, as if it were UTC
function wallOf(value: string): Wall {
  const m = STAMP.exec(value.trim());
  const ms = m ? Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)) : NaN;
  if (!m || Number.isNaN(ms) || +m[1]! < 1000) throw fail("invalid_input", `"${value.slice(0, 40)}" is not a date of a calendar file`);
  return { ms, day: m[4] === undefined, utc: m[7] === "Z" };
}

// How far ahead of UTC a named zone's clock is at an instant.
const clocks = new Map<string, Intl.DateTimeFormat | null>();
function clockOf(zone: string): Intl.DateTimeFormat | null {
  if (!clocks.has(zone)) {
    if (clocks.size > 1000) clocks.clear();
    let clock: Intl.DateTimeFormat | null = null;
    try {
      clock = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
    } catch {} // not a name the system knows
    clocks.set(zone, clock);
  }
  return clocks.get(zone)!;
}
function aheadIn(clock: Intl.DateTimeFormat, at: number): number {
  const p = Object.fromEntries(clock.formatToParts(at).map((x) => [x.type, x.value])) as Record<string, string>;
  return Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!, +p.second!) - Math.floor(at / 1000) * 1000;
}
function inNamed(clock: Intl.DateTimeFormat, wall: number): number {
  const first = wall - aheadIn(clock, wall);
  const second = wall - aheadIn(clock, first);
  // The hour a clock skips: the offset before it, as RFC 5545 says.
  return wall === second + aheadIn(clock, second) ? second : Math.max(first, second);
}

// A zone the file describes itself ("E. South America Standard Time"): which of its rules began last before `wall`.
const DAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
const offsetOf = (value: string) => {
  const m = /^([+-])(\d{2})(\d{2})(\d{2})?$/.exec(value.trim());
  if (!m) throw fail("invalid_input", `"${value.slice(0, 20)}" is not an offset of a time zone`);
  return (m[1] === "-" ? -1 : 1) * (+m[2]! * 3600 + +m[3]! * 60 + +(m[4] ?? 0)) * 1000;
};
type Rule = { first: number; before: number; after: number; until: number; dates: number[]; inYear: ((year: number) => number) | null };
function ruleOf(block: Block): Rule {
  const first = wallOf(get(block, "DTSTART")?.value ?? "").ms;
  const [before, after] = [offsetOf(get(block, "TZOFFSETFROM")?.value ?? ""), offsetOf(get(block, "TZOFFSETTO")?.value ?? "")];
  const said = get(block, "RRULE")?.value;
  if (!said) {
    const dates = block.lines.filter((l) => l.name === "RDATE").flatMap((l) => l.value.split(",")).slice(0, 500).map((d) => wallOf(d).ms);
    return { first, before, after, until: Infinity, dates, inYear: null };
  }
  const r = Object.fromEntries(said.toUpperCase().split(";").map((x) => x.split("="))) as Record<string, string | undefined>;
  const day = /^([+-]?[1-5])?(SU|MO|TU|WE|TH|FR|SA)$/.exec(r.BYDAY ?? "");
  const began = new Date(first);
  const month = Number(r.BYMONTH ?? began.getUTCMonth() + 1);
  const days = (r.BYMONTHDAY ?? (day ? "" : String(began.getUTCDate()))).split(",").filter(Boolean).map(Number);
  if (r.FREQ !== "YEARLY" || (r.BYDAY && !day) || !(month >= 1 && month <= 12) || days.some((d) => !(d >= 1 && d <= 31))) throw fail("invalid_input", "the calendar describes a time zone with a rule this node does not read");
  const time = ((first % DAY_MS) + DAY_MS) % DAY_MS;
  const nth = Number(day?.[1] ?? 1);
  const want = DAYS.indexOf(day?.[2] ?? "");
  // BYMONTHDAY=8,9,..,14 with a day says "the second" another way.
  const from = days.length ? Math.min(...days) : 1 + (nth - 1) * 7;
  const inYear = (year: number) => {
    if (!day) return Date.UTC(year, month - 1, from) + time;
    if (nth < 0) {
      const last = Date.UTC(year, month, 0);
      return last - (((new Date(last).getUTCDay() - want + 7) % 7) + (-nth - 1) * 7) * DAY_MS + time;
    }
    const start = Date.UTC(year, month - 1, from);
    return start + ((want - new Date(start).getUTCDay() + 7) % 7) * DAY_MS + time;
  };
  // UNTIL is in UTC: a day more covers any offset, and no clock changes twice in a day.
  return { first, before, after, until: r.UNTIL ? wallOf(r.UNTIL).ms + DAY_MS : Infinity, dates: [], inYear };
}
// Which of a zone's rules began last before `wall`: that one's offset is in force.
const rulesOf = new WeakMap<Block, Rule[]>();
function inDescribed(zone: Block, wall: number): number {
  let rules = rulesOf.get(zone);
  if (!rules) {
    if (zone.blocks.length > MAX_RULES) throw fail("too_large", `a time zone of the calendar has over ${MAX_RULES} rules`);
    rules = zone.blocks.map(ruleOf).sort((a, b) => a.first - b.first);
    rulesOf.set(zone, rules);
  }
  let [last, offset] = [-Infinity, rules[0]!.before];
  for (const rule of rules) {
    if (rule.first > wall) break;
    let start = rule.first;
    for (const d of rule.dates) if (d <= wall && d > start) start = d;
    if (rule.inYear) {
      const year = new Date(Math.min(wall, rule.until)).getUTCFullYear();
      const near = [year, year - 1].map(rule.inYear).find((at) => at >= rule.first && at <= wall && at <= rule.until);
      if (near !== undefined) start = near;
    }
    if (start >= last) [last, offset] = [start, rule.after];
  }
  return wall - offset;
}

const DURATION = /^([+-]?)P(?:(\d{1,5})W)?(?:(\d{1,6})D)?(?:T(?:(\d{1,6})H)?(?:(\d{1,7})M)?(?:(\d{1,9})S)?)?$/;
function durationOf(value: string): number {
  const m = DURATION.exec(value.trim());
  if (!m) throw fail("invalid_input", `"${value.slice(0, 40)}" is not a duration of a calendar file`);
  const [w, d, h, min, s] = m.slice(2).map((x) => Number(x ?? 0)) as [number, number, number, number, number];
  return (m[1] === "-" ? -1 : 1) * ((((w * 7 + d) * 24 + h) * 60 + min) * 60 + s) * 1000;
}

const personOf = (l: Line): Person => ({
  name: l.params.CN?.trim() || null,
  email: /^mailto:(.+)$/i.exec(l.value.trim())?.[1]?.trim() ?? l.params.EMAIL ?? null,
  status: l.params.PARTSTAT?.toLowerCase() ?? null,
});
const iso = (ms: number, day: boolean) => {
  if (Math.abs(ms) > 8.64e15) throw fail("invalid_input", "the calendar has a date no clock reaches");
  return day ? new Date(ms).toISOString().slice(0, 10) : new Date(ms).toISOString().replace(".000Z", "Z");
};

export default async function execute(input: Input): Promise<Output> {
  if ((input.text === undefined) === (input.contentBase64 === undefined)) throw fail("invalid_input", "give text or contentBase64, one of them");
  const text = (input.text ?? Buffer.from(input.contentBase64!, "base64").toString("utf8")).replace(/^\uFEFF/, "");
  if (Buffer.byteLength(text) > MAX_BYTES) throw fail("too_large", "the calendar is over 5 MB");
  if (input.timezone && !clockOf(input.timezone)) throw fail("invalid_input", `there is no time zone "${input.timezone}"`);
  const calendars = blocksOf(text).blocks.filter((b) => b.kind === "VCALENDAR");
  if (!calendars.length) throw fail("invalid_input", "this is not a calendar file (.ics)");

  const events: Event[] = [];
  let excluded = 0;
  for (const calendar of calendars) {
    const zones = new Map(calendar.blocks.filter((b) => b.kind === "VTIMEZONE").map((b) => [get(b, "TZID")?.value.trim() ?? "", b]));
    // A line's times: in UTC, in the zone it names, or, with none, in the one the caller gives.
    const timesOf = (l: Line): { ms: number; day: boolean }[] =>
      l.value.split(",").map((one) => {
        const wall = wallOf(one);
        if (wall.day || wall.utc) return wall;
        const id = l.params.TZID?.trim();
        const zone = id ? zones.get(id) : undefined;
        const clock = clockOf((id ? id.replace(/^\//, "") : input.timezone) ?? "UTC");
        if (clock) return { ms: inNamed(clock, wall.ms), day: false };
        if (zone?.blocks.length) return { ms: inDescribed(zone, wall.ms), day: false };
        throw fail("invalid_input", `the calendar uses a time zone it does not describe: ${id?.slice(0, 80)}`);
      });
    const timeOf = (l: Line) => timesOf({ ...l, value: l.value.split(",", 1)[0]! })[0]!;
    for (const e of calendar.blocks) {
      if (e.kind !== "VEVENT") continue;
      if (events.length >= MAX_EVENTS) throw fail("too_large", `the calendar has over ${MAX_EVENTS} events`);
      const [from, to, long, again, stamp, by] = ["DTSTART", "DTEND", "DURATION", "RECURRENCE-ID", "LAST-MODIFIED", "ORGANIZER"].map((n) => get(e, n));
      if (!from) throw fail("invalid_input", "an event of the calendar has no start");
      const without = e.lines.filter((l) => l.name === "EXDATE");
      for (const l of without) excluded += l.value.split(",").length;
      if (excluded > MAX_EXCLUDED) throw fail("too_large", `the calendar leaves out over ${MAX_EXCLUDED} times`);
      const start = timeOf(from);
      const end = to ? timeOf(to).ms : long ? start.ms + durationOf(long.value) : start.day ? start.ms + DAY_MS : null;
      events.push({
        uid: textOf(e, "UID"), title: textOf(e, "SUMMARY") ?? "", description: textOf(e, "DESCRIPTION"), location: textOf(e, "LOCATION"),
        url: get(e, "URL")?.value.trim() || null, status: textOf(e, "STATUS")?.toLowerCase() ?? null,
        start: iso(start.ms, start.day), end: end === null ? null : iso(end, start.day), allDay: start.day, timezone: from.params.TZID?.trim() ?? null,
        recurrence: get(e, "RRULE")?.value.trim() ?? null, recurrenceId: again ? iso(timeOf(again).ms, timeOf(again).day) : null,
        excluded: without.flatMap(timesOf).map((t) => iso(t.ms, t.day)),
        organizer: by ? personOf(by) : null, attendees: e.lines.filter((l) => l.name === "ATTENDEE").slice(0, MAX_ATTENDEES).map(personOf),
        sequence: Number(/^\d{1,9}$/.exec(get(e, "SEQUENCE")?.value.trim() ?? "")?.[0] ?? 0), updatedAt: stamp ? iso(timeOf(stamp).ms, false) : null,
      });
    }
  }
  return { name: textOf(calendars[0]!, "X-WR-CALNAME") ?? textOf(calendars[0]!, "NAME"), method: textOf(calendars[0]!, "METHOD"), events };
}
