// postiz/upload-from-url@1: Copies a file with a public address to Postiz, for a post's images. A repeated step
// may copy it twice.
import { call, type Ctx } from "../lib/client.ts";

type Input = { url: string };
type Output = { id: string; url: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/upload-from-url", { json: { url: input.url } });
  return { id: data.id, url: data.path };
}
