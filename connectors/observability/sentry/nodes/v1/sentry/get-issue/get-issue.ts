// sentry/get-issue@1: Reads an issue, with the error and stack of its latest event.
import { call, type Ctx, issues } from "../lib/client.ts";

type Input = { issueId: string };
type Output = {
  id: string;
  shortId: string;
  title: string;
  culprit: string;
  level: string;
  issueStatus: string;
  events: number;
  users: number;
  firstSeen: string;
  lastSeen: string;
  project: string;
  url: string;
  latest: { eventId: string; at: string; message: string; stack: string[]; tags: Record<string, unknown> };
};

const issueOf = (x: any) => ({
  id: x.id, shortId: x.shortId, title: x.title, culprit: x.culprit ?? "", level: x.level, issueStatus: x.status, events: Number(x.count ?? 0), users: x.userCount ?? 0, firstSeen: x.firstSeen,
  lastSeen: x.lastSeen, project: x.project?.slug ?? "", url: x.permalink,
});

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const path = `${issues(ctx)}/${encodeURIComponent(input.issueId)}`;
  const { data: issue } = await call(ctx, "GET", `${path}/`);
  const { data: event } = await call(ctx, "GET", `${path}/events/latest/`);
  const errors = event.entries?.find((x: any) => x.type === "exception")?.data?.values ?? [];
  const last = errors.at(-1);
  const frames = [...(last?.stacktrace?.frames ?? [])].reverse().slice(0, 20);
  return {
    ...issueOf(issue),
    latest: {
      eventId: event.eventID, at: event.dateCreated, message: last ? `${last.type}: ${last.value ?? ""}` : (event.message ?? event.title ?? ""),
      stack: frames.map((f: any) => `${f.filename ?? f.module ?? "?"}:${f.lineNo ?? "?"} ${f.function ?? ""}`.trim()), tags: Object.fromEntries((event.tags ?? []).map((t: any) => [t.key, t.value])),
    },
  };
}
