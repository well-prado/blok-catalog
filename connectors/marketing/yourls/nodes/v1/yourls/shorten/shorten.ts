// yourls/shorten@1: With YOURLS_UNIQUE_URLS (the default) an address has one link, so repeating it is safe;
// without it, a repeat makes another.
import { call, type Ctx } from "../lib/client.ts";

type Input = { url: string; keyword?: string; title?: string };
type Output = { shortUrl: string; keyword: string; existed: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/yourls-api.php", { form: { action: "shorturl", url: input.url, keyword: input.keyword, title: input.title } });
  return { shortUrl: data.shorturl, keyword: data.url?.keyword ?? new URL(data.shorturl).pathname.slice(1), existed: data.status === "fail" };
}
