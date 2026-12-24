// yourls/expand@1: Reads where a short link goes.
import { call, type Ctx } from "../lib/client.ts";

type Input = { shortUrl: string };
type Output = { url: string; title: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/yourls-api.php", { form: { action: "expand", shorturl: input.shortUrl } });
  return { url: data.longurl, title: data.title ?? "" };
}
