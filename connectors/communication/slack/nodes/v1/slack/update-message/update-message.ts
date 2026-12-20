// slack/update-message@1: replaces a bot message's text and blocks (Web API chat.update).
// The token comes only from the step's `slack` connection. Setting a message to the same content again changes
// nothing, so unlike a post this runs on every start of the step (and a timeout is safe to retry).
import { fail, refusal, unanswered } from "../lib/errors.ts";

type Input = { channel: string; ts: string; text: string; blocks?: object[] };
type Ctx = { connections?: { slack?: { botToken?: string; apiBase?: string } } };
type Output = { channel: string; ts: string };

const TIMEOUT_MS = 10_000;

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.slack;
  if (!conn?.botToken) throw new Error("the slack connection has no botToken field");
  if (!input.channel || !input.ts) throw fail("invalid_input", "channel and ts are required");
  if (!input.text?.trim()) throw fail("invalid_input", "text is empty");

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
  } catch (e) {
    throw unanswered(e, "; running the step again is safe");
  }

  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {}
  if (res.status === 200 && body?.ok) return { channel: body.channel, ts: body.ts };
  const said = typeof body?.error === "string" ? body.error : `HTTP ${res.status}`;
  throw refusal(res.status, said, res.headers.get("retry-after"));
}
