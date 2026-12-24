// bitly/count-clicks@1: Counts a short link's clicks in the last days.
import { call, type Ctx } from "../lib/client.ts";

type Input = { id: string; days?: number };
type Output = { clicks: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const path = `/bitlinks/${input.id.replace(/^https?:\/\//, "").split("/").map(encodeURIComponent).join("/")}/clicks/summary`;
  const { data } = await call(ctx, "GET", path, { query: { unit: "day", units: input.days ?? -1 } });
  return { clicks: data.total_clicks };
}
