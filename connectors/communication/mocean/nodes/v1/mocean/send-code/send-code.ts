// mocean/send-code@1: Texts a number a code that Mocean makes and keeps, to prove who holds it.
// Mocean takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, connection, type Ctx, checked } from "../lib/client.ts";

type Input = { to: string; brand: string; digits?: 4 | 6; expiresInSeconds?: number; sender?: string };
type Output = { status: "sent" | "maybe_sent"; requestId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  const { data } = await call(ctx, "POST", "/verify/req/sms", {
    form: {
      "mocean-to": input.to.replace(/^\+/, ""), "mocean-brand": input.brand, "mocean-from": input.sender ?? connection(ctx).sender, "mocean-code-length": input.digits, "mocean-pin-validity": input.expiresInSeconds,
      "mocean-resp-format": "json",
    },
    write: true,
  });
  return { status: "sent", requestId: checked(data, "verify").reqid };
}
