// instagram/get-media-status@1: Says whether a container is ready to publish.
import { call, type Ctx } from "../lib/client.ts";

type Input = { containerId: string };
type Output = { mediaStatus: string; ready: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/${encodeURIComponent(input.containerId)}`, { query: { fields: "status_code" } });
  return { mediaStatus: data.status_code, ready: data.status_code === "FINISHED" };
}
