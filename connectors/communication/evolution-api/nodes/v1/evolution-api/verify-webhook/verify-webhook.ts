// evolution-api/verify-webhook@1: Checks that an event comes from your server (the secret set-webhook gave it) and
// answers it, without the server's key.
import { fail, type Ctx, textOf } from "../lib/client.ts";
import { createHash, timingSafeEqual } from "node:crypto";

type Input = { secret: string; body: string };
type Output = {
  type: string;
  instance: string;
  chatId: string | null;
  messageId: string | null;
  fromMe: boolean | null;
  name: string | null;
  text: string | null;
  data: unknown;
};

const digest = (text: string) => createHash("sha256").update(text).digest(); // the same length whatever comes, for the constant-time comparison

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.["evolution-api"]?.webhookSecret;
  if (!secret) throw new Error("the evolution-api connection has no webhookSecret field");
  if (!timingSafeEqual(digest(input.secret), digest(secret))) throw fail("invalid_signature", "the secret is not the one set-webhook gave the server");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  return {
    type: String(event?.event ?? ""), instance: String(event?.instance ?? ""), chatId: event?.data?.key?.remoteJid ?? null, messageId: event?.data?.key?.id ?? null,
    fromMe: event?.data?.key?.fromMe ?? null, name: event?.data?.pushName ?? null, text: textOf(event?.data?.message), data: event?.data ?? null,
  };
}
