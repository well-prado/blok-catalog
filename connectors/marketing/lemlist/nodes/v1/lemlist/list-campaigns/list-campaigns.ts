// lemlist/list-campaigns@1: Lists the team's campaigns.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  state?: "running" | "paused" | "draft" | "ended" | "archived" | "errors";
  limit?: number;
  offset?: number;
};
type Output = { campaigns: { id: string; name: string; state: string; createdAt: string }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/campaigns", { query: { version: "v2", status: input.state, limit: input.limit ?? 100, offset: input.offset } });
  const list = Array.isArray(data) ? data : (data?.campaigns ?? []);
  return { campaigns: list.map((c: any) => ({ id: c._id, name: c.name, state: c.status ?? "", createdAt: c.createdAt ?? "" })) };
}
