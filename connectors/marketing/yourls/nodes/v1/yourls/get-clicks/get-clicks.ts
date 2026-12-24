// yourls/get-clicks@1: Reads how many times a short link was opened.
import { call, type Ctx } from "../lib/client.ts";

type Input = { shortUrl: string };
type Output = { url: string; title: string; clicks: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/yourls-api.php", { form: { action: "url-stats", shorturl: input.shortUrl } });
  return { url: data.link.url, title: data.link.title ?? "", clicks: Number(data.link.clicks) };
}
