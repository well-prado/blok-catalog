// signl4/resolve-alert@1: Closes the alert sent with an external id; repeating it changes nothing.
import { call, type Ctx } from "../lib/client.ts";

type Input = { externalId: string; acknowledge?: boolean };
type Output = { eventId: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "", { json: { "X-S4-ExternalID": input.externalId, "X-S4-Status": input.acknowledge ? "acknowledged" : "resolved" } });
  return { eventId: data.eventId ?? "" };
}
