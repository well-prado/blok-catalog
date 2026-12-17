// slack/webhook-send@1: posts a message through a Slack incoming webhook.
// The webhook URL is the secret: it comes only from the step's `slack` connection and never enters an error. A
// webhook takes no idempotency key, so a step that has started before posts nothing and answers maybe_sent.

type Input = { text: string; blocks?: object[] };
type Ctx = { stepStarts?: number | null; connections?: { slack?: { webhookUrl?: string } } };
type Output = { status: "sent" | "maybe_sent" };

const TIMEOUT_MS = 10_000;

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const url = ctx.connections?.slack?.webhookUrl;
  if (!url || !URL.canParse(url)) throw new Error("the slack connection's webhookUrl field is missing or not a URL");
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
  } catch (e: any) {
    // Never the error's own message: it can carry the URL.
    throw fail("slack_unreachable", `Slack did not answer (${e?.code ?? e?.name}); the message may have been sent`);
  }

  if (res.status === 200 && text === "ok") return { status: "sent" };
  // Slack answers an error word (no_service, invalid_payload, …); anything else is not echoed.
  const said = /^[a-z_]{1,64}$/.test(text) ? text : `HTTP ${res.status}`;
  if (res.status === 429) throw fail("slack_rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
  if (res.status >= 500) throw fail("slack_unreachable", `${said}; the message may have been sent`);
  throw fail("slack_refused", said);
}
