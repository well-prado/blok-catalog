import { describe, expect, test } from "bun:test";
import execute from "./read.ts";

const file = (...lines: string[]) => ["BEGIN:VCALENDAR", "VERSION:2.0", ...lines, "END:VCALENDAR", ""].join("\r\n");
const event = (...lines: string[]) => ["BEGIN:VEVENT", "UID:1", "SUMMARY:x", ...lines, "END:VEVENT"];
const start = async (...lines: string[]) => (await execute({ text: file(...lines) })).events[0]!.start;
const code = (input: Parameters<typeof execute>[0]) => execute(input).then(() => "none", (e) => e.code);

// How Outlook describes São Paulo (no change since 2019) and New York (with a rule each way).
const OUTLOOK_NY = ["BEGIN:VTIMEZONE", "TZID:Eastern Standard Time", "BEGIN:STANDARD", "DTSTART:16010101T020000", "TZOFFSETFROM:-0400", "TZOFFSETTO:-0500", "RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=1SU;BYMONTH=11", "END:STANDARD",
  "BEGIN:DAYLIGHT", "DTSTART:16010101T020000", "TZOFFSETFROM:-0500", "TZOFFSETTO:-0400", "RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=2SU;BYMONTH=3", "END:DAYLIGHT", "END:VTIMEZONE"];

describe("ics/read@1", () => {
  test("an invitation: folded lines, escapes, people with a comma and a colon in the name", async () => {
    const out = await execute({
      text: file("METHOD:REQUEST", "X-WR-CALNAME:Work", ...event("DTSTART;TZID=America/Sao_Paulo:20260310T090000", "DTEND;TZID=America/Sao_Paulo:20260310T100000", "DESCRIPTION:Line one\\nTwo\\, three\\; C:\\\\new and a lon", " g line",
        'ORGANIZER;CN="Prado, Ana: boss":mailto:ana@example.com', "ATTENDEE;PARTSTAT=ACCEPTED;CN=Bia:MAILTO:bia@example.com", "SEQUENCE:2", "STATUS:CONFIRMED", "RRULE:FREQ=WEEKLY;BYDAY=TU", "EXDATE;TZID=America/Sao_Paulo:20260317T090000,20260324T090000")),
    });
    expect(out).toMatchObject({ name: "Work", method: "REQUEST" });
    expect(out.events[0]).toMatchObject({
      start: "2026-03-10T12:00:00Z", end: "2026-03-10T13:00:00Z", timezone: "America/Sao_Paulo", description: "Line one\nTwo, three; C:\\new and a long line", sequence: 2, status: "confirmed",
      organizer: { name: "Prado, Ana: boss", email: "ana@example.com", status: null }, attendees: [{ name: "Bia", email: "bia@example.com", status: "accepted" }],
      recurrence: "FREQ=WEEKLY;BYDAY=TU", excluded: ["2026-03-17T12:00:00Z", "2026-03-24T12:00:00Z"],
    });
  });

  test("a zone only the file knows follows its rules, on both sides of each change", async () => {
    const at = (when: string) => start(...OUTLOOK_NY, ...event(`DTSTART;TZID=Eastern Standard Time:${when}`));
    expect(await at("20260115T120000")).toBe("2026-01-15T17:00:00Z");
    expect(await at("20260308T015900")).toBe("2026-03-08T06:59:00Z");
    expect(await at("20260308T030000")).toBe("2026-03-08T07:00:00Z");
    expect(await at("20260701T120000")).toBe("2026-07-01T16:00:00Z");
    expect(await at("20261101T030000")).toBe("2026-11-01T08:00:00Z");
    expect(await at("20261231T235959")).toBe("2027-01-01T04:59:59Z");
  });

  test("the described zone and the system's one agree on every 7 hours of 2026", async () => {
    const stamps = Array.from({ length: 1251 }, (_, i) => new Date(Date.UTC(2026, 0, 1) + i * 7 * 3_600_000).toISOString().replace(/[-:]|\.000Z/g, ""))
      .filter((s) => !/^20260308T02|^20261101T01/.test(s)); // the hour that does not exist, and the one that happens twice
    const read = async (zone: string) => (await execute({ text: file(...OUTLOOK_NY, ...stamps.flatMap((s) => event(`DTSTART;TZID=${zone}:${s}`))) })).events.map((e) => e.start);
    expect(await read("Eastern Standard Time")).toEqual(await read("America/New_York"));
  });

  test("days, durations and times with no zone", async () => {
    const { events } = await execute({ timezone: "America/Sao_Paulo", text: file(...event("DTSTART;VALUE=DATE:20261225"), ...event("DTSTART:20260310T090000Z", "DURATION:PT1H30M"), ...event("DTSTART:20260310T090000")) });
    expect(events.map((e) => [e.start, e.end, e.allDay])).toEqual([["2026-12-25", "2026-12-26", true], ["2026-03-10T09:00:00Z", "2026-03-10T10:30:00Z", false], ["2026-03-10T12:00:00Z", null, false]]);
  });

  test("what is not a calendar, or a damaged one, says so", async () => {
    expect(await code({ text: "hello" })).toBe("invalid_input");
    expect(await code({})).toBe("invalid_input");
    expect(await code({ text: "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\n" })).toBe("invalid_input");
    expect(await code({ text: file(...event("DTSTART:tomorrow")) })).toBe("invalid_input");
    expect(await code({ text: file(...event("DTSTART:20261340T990000Z", "DTEND:99999999T000000Z")) })).not.toBe("undefined");
    expect(await code({ text: file(...event("DTSTART;TZID=Mars Time:20260310T090000")) })).toBe("invalid_input");
    expect(await code({ text: file(...event("DTSTART:20260310T090000Z")), timezone: "Mars/Base" })).toBe("invalid_input");
  });

  test("files made to hang it end fast", async () => {
    const began = Date.now();
    expect(await code({ text: file(...Array.from({ length: 5001 }, () => event("DTSTART:20260310T090000Z")).flat()) })).toBe("too_large");
    expect(await code({ text: "x".repeat(5 * 1024 * 1024 + 1) })).toBe("too_large");
    expect(await code({ text: "BEGIN:A\n".repeat(100_000) })).toBe("invalid_input");
    await code({ text: `BEGIN:VCALENDAR\n${`X${"\n ".repeat(1_000_000)}`}\nEND:VCALENDAR` });
    await code({ text: file(...event(`DTSTART${";A=1".repeat(500_000)}:20260310T090000Z`)) });
    // Many events, each in a zone with many rules.
    const rules = Array.from({ length: 300 }, (_, i) => ["BEGIN:STANDARD", `DTSTART:${1600 + i}0101T000000`, "TZOFFSETFROM:+0000", "TZOFFSETTO:+0100", "RRULE:FREQ=YEARLY;BYMONTH=1;BYDAY=1SU", "END:STANDARD"]).flat();
    expect(await code({ text: file(...event("DTSTART:20260310T090000Z", `EXDATE:${Array(10_001).fill("20260310T090000Z").join(",")}`)) })).toBe("too_large");
    await code({ text: file("BEGIN:VTIMEZONE", "TZID:Z", ...rules, "END:VTIMEZONE", ...Array.from({ length: 10 }, () => event("DTSTART;TZID=Z:20260310T090000", `EXDATE;TZID=Z:${Array(1000).fill("20260310T090000").join(",")}`)).flat()) });
    expect(Date.now() - began).toBeLessThan(5000);
  }, 60_000);
});
