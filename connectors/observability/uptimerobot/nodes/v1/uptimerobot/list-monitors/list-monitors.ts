// uptimerobot/list-monitors@1: Lists the monitors with their status, a page at a time.
import { call, type Ctx, monitorOf } from "../lib/client.ts";

type Input = { status?: string; name?: string; url?: string; tags?: string; limit?: number; cursor?: string };
type Output = {
  monitors: { id: string; name: string; url: string; type: string; status: string; interval: number }[];
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/monitors", { query: { status: input.status, name: input.name, url: input.url, tags: input.tags, limit: input.limit ?? 50, cursor: input.cursor } });
  return { monitors: data.data.map(monitorOf), cursor: data.nextLink ? new URL(data.nextLink, "https://api.uptimerobot.com").searchParams.get("cursor") : null };
}
