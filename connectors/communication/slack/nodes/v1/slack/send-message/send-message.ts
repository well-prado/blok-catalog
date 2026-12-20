// slack/send-message@1: posts a message with a Slack bot (Web API chat.postMessage).
// The token comes only from the step's `slack` connection. Slack takes no idempotency key, so a step that has started
// before (ctx.stepStarts > 1: a crash or timeout after it began) posts nothing and answers maybe_sent.
import { fail, refusal, unanswered } from "../lib/errors.ts";

type Input = { channel: string; text: string; blocks?: object[]; threadTs?: string; threadId?: string };
type Ctx = {
  stepStarts?: number | null;
  connections?: { slack?: { botToken?: string; apiBase?: string } };
};
type Output = { status: "sent" | "maybe_sent"; channel: string; ts?: string; id: string; provider: "slack" };

const TIMEOUT_MS = 10_000;
const MAYBE = "; the message may have been sent";

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.slack;
  if (!conn?.botToken) throw new Error("the slack connection has no botToken field");
  if (!input.channel) throw fail("invalid_input", "channel is required");
  if (!input.text?.trim()) throw fail("invalid_input", "text is empty");
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent", channel: input.channel, id: "", provider: "slack" };

  const base = (conn.apiBase ?? "https://slack.com/api").replace(/\/+$/, "");
  const threadTs = input.threadTs ?? input.threadId; // threadId: chat/post@1's name for it
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${base}/chat.postMessage`, {
      method: "POST",
      headers: { authorization: `Bearer ${conn.botToken}`, "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify({ channel: input.channel, text: input.text, blocks: input.blocks, thread_ts: threadTs }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e) {
    throw unanswered(e, MAYBE);
  }

  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {}
  if (res.status === 200 && body?.ok) return { status: "sent", channel: body.channel, ts: body.ts, id: body.ts, provider: "slack" };
  const said = typeof body?.error === "string" ? body.error : `HTTP ${res.status}`;
  throw refusal(res.status, said, res.headers.get("retry-after"), MAYBE);
}
