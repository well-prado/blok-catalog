// calcom/list-bookings@1: GET /v2/bookings (cal-api-version 2024-08-13), one page. Reads only, so a retry is safe.
import { calcom, fail, type CalcomCtx } from "../lib/client.ts";

type Input = {
  status?: ("upcoming" | "recurring" | "past" | "cancelled" | "unconfirmed")[];
  attendeeEmail?: string;
  eventTypeId?: number;
  afterStart?: string;
  beforeEnd?: string;
  sortStart?: "asc" | "desc";
  take?: number;
  skip?: number;
};
type Person = { name: string; email: string; timeZone?: string };
type Booking = {
  id: number;
  uid: string;
  title: string;
  status: string;
  start: string;
  end: string;
  duration?: number;
  eventTypeId?: number;
  meetingUrl?: string;
  location?: string;
  attendees: Person[];
  hosts: { name: string; email: string }[];
};
type Output = { bookings: Booking[]; totalItems: number; hasNextPage: boolean; nextSkip?: number };

export const API_VERSION = "2024-08-13";

const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
const int = (v: unknown) => (Number.isInteger(v) ? (v as number) : undefined);

function booking(b: any): Booking {
  const out: Booking = {
    id: Number(b.id),
    uid: String(b.uid ?? ""),
    title: String(b.title ?? ""),
    status: String(b.status ?? ""),
    start: String(b.start ?? ""),
    end: String(b.end ?? ""),
    attendees: (b.attendees ?? []).map((a: any) => ({ name: String(a.name ?? ""), email: String(a.email ?? ""), ...(str(a.timeZone) ? { timeZone: a.timeZone } : {}) })),
    hosts: (b.hosts ?? []).map((h: any) => ({ name: String(h.name ?? ""), email: String(h.email ?? "") })),
  };
  const extra = { duration: int(b.duration), eventTypeId: int(b.eventTypeId ?? b.eventType?.id), meetingUrl: str(b.meetingUrl), location: str(b.location) };
  for (const [k, v] of Object.entries(extra)) if (v !== undefined) (out as any)[k] = v;
  return out;
}

export default async function execute(input: Input, ctx: CalcomCtx): Promise<Output> {
  if (input.afterStart && input.beforeEnd && Date.parse(input.afterStart) >= Date.parse(input.beforeEnd)) {
    throw fail("invalid_input", "afterStart must come before beforeEnd");
  }
  const take = input.take ?? 100;
  const skip = input.skip ?? 0;
  const q = new URLSearchParams({ take: String(take), skip: String(skip) });
  if (input.status?.length) q.set("status", input.status.join(","));
  if (input.attendeeEmail) q.set("attendeeEmail", input.attendeeEmail);
  if (input.eventTypeId !== undefined) q.set("eventTypeId", String(input.eventTypeId));
  if (input.afterStart) q.set("afterStart", input.afterStart);
  if (input.beforeEnd) q.set("beforeEnd", input.beforeEnd);
  if (input.sortStart) q.set("sortStart", input.sortStart);

  const body = await calcom(ctx, "GET", `/v2/bookings?${q}`, API_VERSION);
  const data: any[] = Array.isArray(body?.data) ? body.data : [];
  const p = body?.pagination ?? {};
  const hasNextPage = Boolean(p.hasNextPage);
  return {
    bookings: data.map(booking),
    totalItems: int(p.totalItems) ?? data.length,
    hasNextPage,
    ...(hasNextPage ? { nextSkip: skip + data.length } : {}),
  };
}
