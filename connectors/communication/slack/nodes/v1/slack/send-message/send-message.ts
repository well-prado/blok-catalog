// slack/send-message@1: posts a message with a Slack bot (Web API chat.postMessage).
// The token comes only from the step's `slack` connection. Slack takes no idempotency key, so a step that has started
// before (ctx.stepStarts > 1: a crash or timeout after it began) posts nothing and answers maybe_sent.

type Input = { channel: string; text: string; blocks?: object[]; threadTs?: string };
type Ctx = {
  stepStarts?: number | null;
  connections?: { slack?: { botToken?: string; apiBase?: string } };
};
type Output = { status: "sent" | "maybe_sent"; channel: string; ts?: string };

const TIMEOUT_MS = 10_000;
// Slack's own words for a failure on its side: the post may have gone through.
const TRANSIENT = new Set(["internal_error", "fatal_error", "service_unavailable"]);

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.slack;
  if (!conn?.botToken) throw new Error("the slack connection has no botToken field");
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent", channel: input.channel };

  const base = (conn.apiBase ?? "https://slack.com/api").replace(/\/+$/, "");
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${base}/chat.postMessage`, {
      method: "POST",
      headers: { authorization: `Bearer ${conn.botToken}`, "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify({ channel: input.channel, text: input.text, blocks: input.blocks, thread_ts: input.threadTs }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e: any) {
    throw fail("slack_unreachable", `Slack did not answer (${e?.code ?? e?.name}); the message may have been sent`);
  }

  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {}
  if (res.status === 200 && body?.ok) return { status: "sent", channel: body.channel, ts: body.ts };
  const said = typeof body?.error === "string" ? body.error : `HTTP ${res.status}`;
  if (res.status === 429 || said === "ratelimited" || said === "rate_limited") {
    throw fail("slack_rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
  }
  if (res.status >= 500 || TRANSIENT.has(said)) throw fail("slack_unreachable", `${said}; the message may have been sent`);
  throw fail("slack_refused", said);
}
