// slack/webhook-send@1: posts a message through a Slack incoming webhook.
// The webhook URL is the secret: it comes only from the step's `slack` connection and never enters an error. A
// webhook takes no idempotency key, so a step that has started before posts nothing and answers maybe_sent.
import { fail, refusal, unanswered } from "../lib/errors.ts";

type Input = { text: string; blocks?: object[] };
type Ctx = { stepStarts?: number | null; connections?: { slack?: { webhookUrl?: string } } };
type Output = { status: "sent" | "maybe_sent" };

const TIMEOUT_MS = 10_000;
const MAYBE = "; the message may have been sent";

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const url = ctx.connections?.slack?.webhookUrl;
  if (!url || !URL.canParse(url)) throw new Error("the slack connection's webhookUrl field is missing or not a URL");
  if (!input.text?.trim()) throw fail("invalid_input", "text is empty");
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };

  let res: Response;
  let text: string;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify({ text: input.text, blocks: input.blocks }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = (await res.text()).trim();
  } catch (e) {
    throw unanswered(e, MAYBE);
  }

  if (res.status === 200 && text === "ok") return { status: "sent" };
  // Slack answers an error word (no_service, invalid_payload, …); anything else is not echoed.
  const said = /^[a-z_]{1,64}$/.test(text) ? text : `HTTP ${res.status}`;
  throw refusal(res.status, said, res.headers.get("retry-after"), MAYBE);
}
