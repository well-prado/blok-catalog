// evolution-api/set-webhook@1: Says where the server sends an instance's events, with the connection's
// webhookSecret in a header.
import { call, connection, type Ctx } from "../lib/client.ts";

type Input = { instance: string; url: string; events?: string[]; withFiles?: boolean };
type Output = { status: "set" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = connection(ctx).webhookSecret;
  if (!secret) throw new Error("the evolution-api connection has no webhookSecret field, which verify-webhook wants");
  await call(ctx, "POST", `/webhook/set/${encodeURIComponent(input.instance)}`, {
    json: {
      webhook: {
        enabled: true, url: input.url, headers: { "x-webhook-secret": secret }, byEvents: false, base64: input.withFiles ?? false, events: input.events ?? ["MESSAGES_UPSERT"],
      },
    },
  });
  return { status: "set" };
}
