// pagerduty/resolve-alert@1: Closes an alert. Repeating it changes nothing.
import { call, connection, type Ctx } from "../lib/client.ts";

type Input = { dedupKey: string };
type Output = { dedupKey: string; message: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/v2/enqueue", { json: { routing_key: connection(ctx).routingKey, event_action: "resolve", dedup_key: input.dedupKey } });
  return { dedupKey: data.dedup_key, message: data.message };
}
