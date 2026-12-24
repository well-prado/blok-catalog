// twilio/list-messages@1: Lists messages sent and received, the newest first.
import { call, type Ctx, account } from "../lib/client.ts";

type Input = { to?: string; from?: string; sentAfter?: string; limit?: number };
type Output = {
  messages: { sid: string; from: string; to: string; text: string; status: string; inbound: boolean; sentAt: string | null; media: number }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `${account(ctx)}/Messages.json`, { query: { To: input.to, From: input.from, "DateSent>": input.sentAfter, PageSize: input.limit ?? 50 } });
  const messages = data.messages.map((m: any) => ({
    sid: m.sid, from: m.from ?? "", to: m.to ?? "", text: m.body ?? "", status: m.status, inbound: m.direction === "inbound", media: Number(m.num_media ?? 0),
    sentAt: m.date_sent ? new Date(m.date_sent).toISOString() : null,
  }));
  return { messages };
}
