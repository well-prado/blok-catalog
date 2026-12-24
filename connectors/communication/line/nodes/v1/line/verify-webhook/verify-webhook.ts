// line/verify-webhook@1: Checks LINE's signature over the raw body and answers its events: messages, new friends,
// button taps.
import { fail, type Ctx } from "../lib/client.ts";
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { signature: string; body: string };
type Output = {
  events: { eventId: string; type: string; redelivered: boolean; at: string; userId: string | null; chatId: string | null; replyToken: string | null; messageId: string | null; messageType: string | null; text: string | null; event: unknown }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.line?.channelSecret;
  if (!secret) throw new Error("the line connection has no channelSecret field");
  const want = Buffer.from(createHmac("sha256", secret).update(input.body).digest("base64"));
  const got = Buffer.from(input.signature);
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw fail("invalid_signature", "X-Line-Signature does not match the body");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  return {
    events: (event?.events ?? []).map((x: any) => ({
      eventId: x.webhookEventId ?? "", type: x.type ?? "", redelivered: x.deliveryContext?.isRedelivery === true, at: new Date(x.timestamp ?? 0).toISOString(),
      userId: x.source?.userId ?? null, chatId: x.source?.groupId ?? x.source?.roomId ?? x.source?.userId ?? null, replyToken: x.replyToken ?? null,
      messageId: x.message?.id ?? null, messageType: x.message?.type ?? null, text: x.message?.text ?? x.postback?.data ?? null, event: x,
    })),
  };
}
