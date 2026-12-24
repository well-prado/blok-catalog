// gitea/get-file@1: Reads a file of a repository.
import { call, fail, type Ctx, at, files } from "../lib/client.ts";

type Input = { repo: string; path: string; ref?: string };
type Output = { contentBase64: string; text: string | null; size: number; sha: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", at(input.repo, `/contents/${files(input.path)}`), { query: { ref: input.ref } });
  if (Array.isArray(data) || data.type !== "file") throw fail("invalid_input", `${input.path} is not a file`);
  const bytes = Buffer.from(data.content ?? "", "base64");
  const text = bytes.toString("utf8");
  return { contentBase64: bytes.toString("base64"), text: Buffer.from(text).equals(bytes) ? text : null, size: data.size, sha: data.sha };
}
