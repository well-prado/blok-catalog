// slack/verify-webhook@1: Checks that a request comes from Slack (X-Slack-Signature over the raw body, 5 minutes
// at most) and answers the event, slash command or button click, parsed.
import { fail, type Ctx } from "../lib/client.ts";
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { signature: string; timestamp: string; body: string };
type Output = { type: string; event: unknown; challenge: string | null };

// Events come as JSON; slash commands as a form, and buttons as a form whose payload field is JSON.
function fromForm(body: string) {
  const form = Object.fromEntries(new URLSearchParams(body));
  return form.payload === undefined ? form : JSON.parse(form.payload);
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.slack?.signingSecret;
  if (!secret) throw new Error("the slack connection has no signingSecret field");
  const want = Buffer.from(`v0=${createHmac("sha256", secret).update(`v0:${input.timestamp}:${input.body}`).digest("hex")}`);
  const got = Buffer.from(input.signature);
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw fail("invalid_signature", "X-Slack-Signature does not match the body");
  const now = (ctx as { now?: number }).now ?? Date.now();
  if (Math.abs(now - Number(input.timestamp) * 1000) > 300_000) throw fail("invalid_signature", "the webhook is more than 5 minutes old");
  let event: any;
  try {
    event = input.body.startsWith("{") ? JSON.parse(input.body) : fromForm(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  return {
    type: event.event?.type ?? (event.command ? "slash_command" : String(event.type ?? "")),
    event,
    challenge: event.type === "url_verification" ? String(event.challenge) : null,
  };
}
