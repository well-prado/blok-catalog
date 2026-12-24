// plivo/get-message@1: Reads whether a message arrived.
import { call, type Ctx } from "../lib/client.ts";

type Input = { id: string };
type Output = { id: string; state: string; errorCode: string | null; to: string; units: number; price: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/Message/${encodeURIComponent(input.id)}/`);
  return { id: data.message_uuid, state: data.message_state, errorCode: data.error_code ?? null, to: data.to_number, units: data.units ?? 0, price: data.total_amount ?? "0" };
}
