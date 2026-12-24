// brightdata/fetch-page@1: Opens a page through Web Unlocker, past captchas and blocks, and answers it as Markdown
// or HTML.
import { call, connection, type Ctx, refused } from "../lib/client.ts";

type Input = { url: string; format?: "markdown" | "html"; country?: string; render?: boolean };
type Output = { status: number; content: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { unlockerZone } = connection(ctx);
  if (!unlockerZone) throw new Error("the brightdata connection has no unlockerZone field");
  const { data, headers } = await call(ctx, "POST", "/request", {
    json: {
      zone: unlockerZone, url: input.url, format: "json", country: input.country,
      data_format: input.format === "html" ? undefined : "markdown", render: input.render ? "true" : undefined,
    },
  });
  refused(headers);
  return { status: data.status_code, content: data.body ?? "" };
}
