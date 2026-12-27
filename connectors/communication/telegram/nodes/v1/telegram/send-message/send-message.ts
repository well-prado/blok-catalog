// telegram/send-message@1: sends a text message with a Telegram bot (Bot API sendMessage).
// The token comes only from the step's `telegram` connection. Telegram takes no idempotency key, so a step that has
// started before (ctx.stepStarts > 1: a crash or timeout after it began) sends nothing and answers maybe_sent.
import { type Buttons, fail, replyMarkup } from "../lib/client.ts";

type Input = {
  chatId: string;
  text: string;
  parseMode?: "HTML" | "MarkdownV2" | "Markdown";
  disableNotification?: boolean;
  linkPreview?: boolean;
  buttons?: Buttons;
  replyToMessageId?: number;
};
type Ctx = {
  stepStarts?: number | null;
  connections?: { telegram?: { token?: string; apiBase?: string } };
};
type Output = { status: "sent" | "maybe_sent"; chatId: string; messageId?: number; date?: number };

const TIMEOUT_MS = 10_000;

// Telegram's answer to the STANDARD.md common codes: its error_code is the HTTP status.
function refusal(status: number, said: string, retryAfter: unknown) {
  if (status === 429) return fail("rate_limited", `${said} (retry after ${retryAfter ?? "?"} s)`);
  if (status === 401) return fail("unauthorized", said);
  if (status === 403) return fail("forbidden", said);
  if (status === 404 || /not found/i.test(said)) return fail("not_found", said);
  if (status === 409) return fail("conflict", said);
  if (status >= 400 && status < 500) return fail("invalid_input", said);
  return fail("upstream_unavailable", `${said}; the message may have been sent`);
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.telegram;
  if (!conn?.token) throw new Error("the telegram connection has no token field");
  const reply_markup = replyMarkup(input.buttons);
  if (!input.text?.trim()) throw fail("invalid_input", "text is empty");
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
        link_preview_options: input.linkPreview === false ? { is_disabled: true } : undefined,
        reply_markup,
        reply_parameters: input.replyToMessageId && { message_id: input.replyToMessageId },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = res.status;
    text = await res.text();
  } catch (e: any) {
    // Never the error's own message: it can carry the URL, and the URL carries the token.
    if (e?.name === "TimeoutError") throw fail("timeout", "Telegram did not answer in time; the message may have been sent");
    throw fail("upstream_unavailable", `Telegram did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name}); the message may have been sent`);
  }

  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {}
  if (status === 200 && body?.ok) {
    return { status: "sent", chatId: String(body.result.chat.id), messageId: body.result.message_id, date: body.result.date };
  }
  const said = typeof body?.description === "string" ? body.description : `HTTP ${status}`;
  throw refusal(status, said, body?.parameters?.retry_after);
}
