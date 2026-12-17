// slack/update-message@1: replaces a bot message's text and blocks (Web API chat.update).
// The token comes only from the step's `slack` connection. Setting a message to the same content again changes
// nothing, so unlike a post this runs on every start of the step.

type Input = { channel: string; ts: string; text: string; blocks?: object[] };
type Ctx = { connections?: { slack?: { botToken?: string; apiBase?: string } } };
type Output = { channel: string; ts: string };

const TIMEOUT_MS = 10_000;
const TRANSIENT = new Set(["internal_error", "fatal_error", "service_unavailable"]);

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.slack;
  if (!conn?.botToken) throw new Error("the slack connection has no botToken field");

  const base = (conn.apiBase ?? "https://slack.com/api").replace(/\/+$/, "");
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${base}/chat.update`, {
      method: "POST",
      headers: { authorization: `Bearer ${conn.botToken}`, "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify({ channel: input.channel, ts: input.ts, text: input.text, blocks: input.blocks }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e: any) {
    throw fail("slack_unreachable", `Slack did not answer (${e?.code ?? e?.name}); running the step again is safe`);
  }

  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {}
  if (res.status === 200 && body?.ok) return { channel: body.channel, ts: body.ts };
  const said = typeof body?.error === "string" ? body.error : `HTTP ${res.status}`;
  if (res.status === 429 || said === "ratelimited" || said === "rate_limited") {
    throw fail("slack_rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
  }
  if (res.status >= 500 || TRANSIENT.has(said)) throw fail("slack_unreachable", said);
  throw fail("slack_refused", said);
}
