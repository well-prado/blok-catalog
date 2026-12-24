// messagebird/get-message@1: Reads whether a message arrived.
import { call, type Ctx } from "../lib/client.ts";

type Input = { id: string };
type Output = {
  id: string;
  reference: string | null;
  recipients: { to: string; state: string; reason: string | null; at: string | null }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/messages/${encodeURIComponent(input.id)}`);
  return {
    id: data.id, reference: data.reference ?? null,
    recipients: data.recipients.items.map((x: any) => ({ to: String(x.recipient), state: x.status, reason: x.statusReason ?? null, at: x.statusDatetime ?? null })),
  };
}
