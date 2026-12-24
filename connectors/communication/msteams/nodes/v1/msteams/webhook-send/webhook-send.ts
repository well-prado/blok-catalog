// msteams/webhook-send@1: posts a message into a Microsoft Teams channel through its webhook URL: a Teams Workflows
// "post to a channel when a webhook request is received" URL (answers 202) or a legacy incoming webhook (answers 200
// "1"). Both take the same Adaptive Card message. Implements chat/post@1. The URL (a secret: it carries its own sig)
// comes only from the step's `msteams` connection and never appears in an error. A Teams webhook takes no idempotency
// key and answers no message id, so a step that has started before (ctx.stepStarts > 1) posts nothing and answers
// maybe_sent, and id is a local reference: the step key (a fresh uuid outside a run).

type Input = {
  text: string;
  channel?: string;
  blocks?: object[];
  card?: Record<string, unknown>;
  threadId?: string;
};
type Ctx = {
  stepKey?: string | null;
  stepStarts?: number | null;
  connections?: { msteams?: { webhookUrl?: string } };
};
type Output = { status: "sent" | "maybe_sent"; provider: "msteams"; id: string };

const TIMEOUT_MS = 10_000;
const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

// A fetch that got no answer: a timeout, or no connection at all. Either way the message may have been posted.
export function networkError(e: any) {
  if (e?.name === "TimeoutError") return fail("timeout", "Teams did not answer in time; the message may have been posted");
  return fail("upstream_unavailable", `Teams did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name}); the message may have been posted`);
}

function webhook(raw: string | undefined) {
  if (!raw) throw fail("unauthorized", "the msteams connection has no webhookUrl field");
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw fail("invalid_input", "the msteams connection's webhookUrl is not a URL");
  }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && LOOPBACK.has(url.hostname)))
    throw fail("invalid_input", "the msteams connection's webhookUrl must be https");
  return url;
}

function message(input: Input) {
  const content = input.card ?? {
    $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
    type: "AdaptiveCard",
    version: "1.4",
    fallbackText: input.text,
    body: input.blocks?.length ? input.blocks : [{ type: "TextBlock", text: input.text, wrap: true }],
  };
  return { type: "message", attachments: [{ contentType: "application/vnd.microsoft.card.adaptive", contentUrl: null, content }] };
}

function statusError(status: number, said: string) {
  if (status === 400 || status === 413 || status === 422) return fail("invalid_input", said);
  if (status === 401) return fail("unauthorized", said);
  if (status === 403) return fail("forbidden", said);
  if (status === 404 || status === 410) return fail("not_found", said);
  if (status === 429) return fail("rate_limited", said);
  if (status >= 400 && status < 500) return fail("provider_rejected", said);
  return fail("upstream_unavailable", `${said}; the message may have been posted`);
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const url = webhook(ctx.connections?.msteams?.webhookUrl);
  if (input.threadId) throw fail("invalid_input", "a Teams webhook cannot reply in a thread: leave threadId out");
  const id = ctx.stepKey ?? crypto.randomUUID();
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent", provider: "msteams", id };

  let status: number;
  let text: string;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(message(input)),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = res.status;
    text = (await res.text()).trim();
  } catch (e) {
    throw networkError(e);
  }
  let body: any = text;
  try {
    body = JSON.parse(text);
  } catch {}
  const words = typeof body === "string" ? body : typeof body?.error?.message === "string" ? `${body.error.message}${body.error.code ? ` (${body.error.code})` : ""}` : "";
  if (status >= 200 && status < 300) {
    // A legacy incoming webhook answers 200 "1" when posted, and 200 with Teams' failure text when not.
    if (body === "" || body === 1 || body === "1" || typeof body === "object") return { status: "sent", provider: "msteams", id };
    if (/HTTP error 429/.test(words)) throw fail("rate_limited", words.slice(0, 300));
    throw fail("provider_rejected", words.slice(0, 300));
  }
  throw statusError(status, (words || `HTTP ${status}`).slice(0, 300) + (words ? "" : " from Teams"));
}
