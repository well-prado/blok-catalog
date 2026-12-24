// vapi/list-assistants@1: Lists the assistants.
import { call, type Ctx } from "../lib/client.ts";

type Input = { limit?: number };
type Output = { assistants: { assistantId: string; name: string }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/assistant", { query: { limit: input.limit } });
  return { assistants: (Array.isArray(data) ? data : []).map((x: any) => ({ assistantId: x.id, name: x.name ?? "" })) };
}
