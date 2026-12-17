// telegram/send-message@1: sends a text message with a Telegram bot (Bot API sendMessage).
// The token comes only from the step's `telegram` connection. Telegram takes no idempotency key, so a step that has
// started before (ctx.stepStarts > 1: a crash or timeout after it began) sends nothing and answers maybe_sent.

type Input = {
  chatId: string;
  text: string;
  parseMode?: "HTML" | "MarkdownV2" | "Markdown";
  disableNotification?: boolean;
};
type Ctx = {
  stepStarts?: number | null;
  connections?: { telegram?: { token?: string; apiBase?: string } };
};
type Output = { status: "sent" | "maybe_sent"; chatId: string; messageId?: number; date?: number };

const TIMEOUT_MS = 10_000;

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.telegram;
  if (!conn?.token) throw new Error("the telegram connection has no token field");
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent", chatId: input.chatId };

  const base = (conn.apiBase ?? "https://api.telegram.org").replace(/\/+$/, "");
  let status: number;
  let text: string;
  try {
    const res = await fetch(`${base}/bot${conn.token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        chat_id: input.chatId,
        text: input.text,
        parse_mode: input.parseMode,
        disable_notification: input.disableNotification,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = res.status;
    text = await res.text();
  } catch (e: any) {
    // Never the error's own message: it can carry the URL, and the URL carries the token.
    throw fail("telegram_unreachable", `Telegram did not answer (${e?.code ?? e?.name}); the message may have been sent`);
  }

  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {}
  if (status === 200 && body?.ok) {
    return { status: "sent", chatId: String(body.result.chat.id), messageId: body.result.message_id, date: body.result.date };
  }
  const said = typeof body?.description === "string" ? body.description : `HTTP ${status}`;
  if (status === 429) {
    throw fail("telegram_rate_limited", `${said} (retry after ${body?.parameters?.retry_after ?? "?"} s)`);
  }
  if (status >= 400 && status < 500) throw fail("telegram_refused", said);
  throw fail("telegram_unreachable", `${said}; the message may have been sent`);
}
