import { describe, expect, test } from "bun:test";
import execute from "./create.ts";

const NOW = Date.UTC(2026, 0, 2, 3, 4, 5);
const make = (events: Parameters<typeof execute>[0]["events"], more = {}) => execute({ events, ...more }, { now: NOW });
const unfold = (text: string) => text.replaceAll("\r\n ", "");
const code = (p: Promise<unknown>) => p.then(() => "none", (e) => e.code);
const BASE = { uid: "a@shop", title: "Visit", start: "2026-03-10T09:00:00-03:00" };

describe("ics/create@1", () => {
  test("an invitation, in UTC, with everything a mail program needs", async () => {
    const out = await make([{ ...BASE, end: "2026-03-10T10:00:00-03:00", organizer: { email: "ana@example.com", name: "Ana" }, attendees: [{ email: "bia@example.com" }], alertMinutes: 30 }], { method: "REQUEST" });
    expect(out.contentType).toBe("text/calendar; charset=utf-8; method=REQUEST");
    expect(Buffer.from(out.contentBase64, "base64").toString()).toBe(out.text);
    expect(unfold(out.text).split("\r\n")).toEqual([
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//BLOK//ics/create//EN", "CALSCALE:GREGORIAN", "METHOD:REQUEST",
      "BEGIN:VEVENT", "UID:a@shop", "DTSTAMP:20260102T030405Z", "DTSTART:20260310T120000Z", "DTEND:20260310T130000Z", "SUMMARY:Visit", "STATUS:CONFIRMED", "SEQUENCE:0",
      'ORGANIZER;CN="Ana":mailto:ana@example.com', "ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:bia@example.com",
      "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Visit", "TRIGGER:-PT30M", "END:VALARM", "END:VEVENT", "END:VCALENDAR", "",
    ]);
  });

  test("no text starts a line of its own, and every line holds 75 bytes", async () => {
    const evil = 'x\r\nATTENDEE:mailto:evil@example.com\nBEGIN:VEVENT\u0000"; ,\\ ' + "ção 🎉 ".repeat(60);
    const { text } = await make([{ ...BASE, title: evil, description: evil, location: evil, uid: evil.slice(0, 80), organizer: { email: "a@example.com", name: evil }, attendees: [{ email: "b@example.com", name: evil }] }], { name: evil });
    expect(unfold(text).split("\r\n").filter((l) => /^(ATTENDEE:|BEGIN:VEVENT)/.test(l))).toEqual(["BEGIN:VEVENT"]);
    expect(text.replaceAll("\r\n", "")).not.toMatch(/[\r\n]/);
    expect(Math.max(...text.split("\r\n").map((l) => Buffer.byteLength(l)))).toBeLessThanOrEqual(75);
    expect(text).not.toContain("\ufffd");
  });

  test("an event that repeats carries its zone and each clock change", async () => {
    const { text } = await make([{ uid: "ny", title: "Weekly", start: "2026-03-02T09:00:00-05:00", timezone: "America/New_York", recurrence: "FREQ=WEEKLY;COUNT=4", excluded: ["2026-03-16T09:00:00-04:00"] }]);
    expect(text).toContain("DTSTART;TZID=America/New_York:20260302T090000");
    expect(text).toContain("EXDATE;TZID=America/New_York:20260316T090000");
    expect(text).toContain("BEGIN:DAYLIGHT\r\nDTSTART:20260308T020000\r\nTZOFFSETFROM:-0500\r\nTZOFFSETTO:-0400\r\nEND:DAYLIGHT");
    expect(text).toContain("BEGIN:STANDARD\r\nDTSTART:20261101T020000\r\nTZOFFSETFROM:-0400\r\nTZOFFSETTO:-0500\r\nEND:STANDARD");
  });

  test("days", async () => {
    expect((await make([{ uid: "d", title: "Holiday", start: "2026-12-25", end: "2026-12-26" }])).text).toContain("DTSTART;VALUE=DATE:20261225\r\nDTEND;VALUE=DATE:20261226");
  });

  test("what cannot be a calendar is refused", async () => {
    expect(await code(make([{ ...BASE, start: "2026-03-10T09:00:00" }]))).toBe("invalid_input");
    expect(await code(make([{ ...BASE, end: "2026-03-10" }]))).toBe("invalid_input");
    expect(await code(make([{ ...BASE, end: "2026-03-09T09:00:00Z" }]))).toBe("invalid_input");
    expect(await code(make([{ ...BASE, recurrence: "FREQ=DAILY" }]))).toBe("invalid_input");
    expect(await code(make([{ ...BASE, timezone: "Mars/Base" }]))).toBe("invalid_input");
    expect(await code(make([BASE], { method: "REQUEST" }))).toBe("invalid_input");
  });
});
