// msgraph/create-event@1: POST /users/{user}/events (or /me/events). ctx.stepKey is the event's transactionId: Graph
// uses it to avoid a second event when the same create is retried, so a step that runs again answers the first event.
import { randomUUID } from "node:crypto";
import { fail, graph, mailbox, type GraphCtx } from "../lib/client.ts";

type When = { dateTime: string; timeZone: string };
type Input = {
  user?: string;
  subject: string;
  body?: string;
  bodyType?: "html" | "text";
  start: When;
  end: When;
  location?: string;
  attendees?: { email: string; name?: string; type?: "required" | "optional" | "resource" }[];
  onlineMeeting?: boolean;
  timeZone?: string;
};
type Output = {
  status: "created";
  eventId: string;
  iCalUId?: string;
  webLink?: string;
  start?: When;
  end?: When;
  onlineMeetingUrl?: string;
};

const when = (w: any): When | undefined => (w?.dateTime && w?.timeZone ? { dateTime: String(w.dateTime), timeZone: String(w.timeZone) } : undefined);

export default async function execute(input: Input, ctx: GraphCtx): Promise<Output> {
  const base = mailbox(ctx, input.user);
  // A quote or line break would end the Prefer header's value.
  if (input.timeZone && /["\r\n]/.test(input.timeZone)) throw fail("invalid_input", "timeZone must be a zone name");
  const event = {
    subject: input.subject,
    ...(input.body !== undefined ? { body: { contentType: input.bodyType === "text" ? "text" : "html", content: input.body } } : {}),
    start: input.start,
    end: input.end,
    ...(input.location ? { location: { displayName: input.location } } : {}),
    ...(input.attendees
      ? {
          attendees: input.attendees.map((a) => ({
            emailAddress: { address: a.email, ...(a.name ? { name: a.name } : {}) },
            type: a.type ?? "required",
          })),
        }
      : {}),
    ...(input.onlineMeeting ? { isOnlineMeeting: true, onlineMeetingProvider: "teamsForBusiness" } : {}),
    transactionId: ctx.stepKey ?? randomUUID(),
  };
  const { body: e } = await graph(ctx, "POST", `${base}/events`, {
    body: event,
    headers: { prefer: `outlook.timezone="${input.timeZone ?? "UTC"}"` },
    maybe: "; the event may have been created: retry the step, its transactionId keeps Graph from making a second one",
  });
  if (typeof e?.id !== "string") throw fail("upstream_unavailable", "Graph answered without an event id; retry the step");
  const start = when(e.start);
  const end = when(e.end);
  const join = e.onlineMeeting?.joinUrl;
  return {
    status: "created",
    eventId: e.id,
    ...(e.iCalUId ? { iCalUId: e.iCalUId } : {}),
    ...(e.webLink ? { webLink: e.webLink } : {}),
    ...(start ? { start } : {}),
    ...(end ? { end } : {}),
    ...(join ? { onlineMeetingUrl: join } : {}),
  };
}
