// serpapi/search@1: Runs any SerpApi engine (google_news, google_images, google_shopping, google_maps, youtube,
// ...) and answers what it answers.
import { call, type Ctx } from "../lib/client.ts";

type Input = { engine: string; params: Record<string, unknown> };
type Output = { data: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  return { data: (await call(ctx, "GET", "/search.json", { query: { ...input.params, engine: input.engine } })).data };
}
