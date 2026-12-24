// telegram/verify-webhook@1: Checks that an update comes from Telegram (the secret set-webhook gave it, compared
// in constant time) and answers it, parsed.
import { fail, type Ctx } from "../lib/client.ts";
import { createHash, timingSafeEqual } from "node:crypto";

type Input = { secretToken: string; body: string };
type Output = { type: string; updateId: number; chatId: string | null; text: string | null; update: unknown };

const digest = (text: string) => createHash("sha256").update(text).digest();

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = (ctx.connections?.telegram as { webhookSecret?: string } | undefined)?.webhookSecret;
  if (!secret) throw new Error("the telegram connection has no webhookSecret field");
  if (!timingSafeEqual(digest(input.secretToken), digest(secret))) throw fail("invalid_signature", "the secret token is not the one given to set-webhook");
  let update: any;
  try {
    update = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  const type = Object.keys(update).find((k) => k !== "update_id") ?? "";
  const inside = update[type] ?? {};
  const chatId = inside.chat?.id ?? inside.message?.chat?.id;
  return { type, updateId: update.update_id, chatId: chatId === undefined ? null : String(chatId), text: inside.text ?? inside.caption ?? inside.data ?? null, update };
}
