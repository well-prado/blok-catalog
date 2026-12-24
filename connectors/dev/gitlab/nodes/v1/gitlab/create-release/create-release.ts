// gitlab/create-release@1: Makes a release, with its tag when there is none. One that exists is a conflict.
import { call, type Ctx } from "../lib/client.ts";

type Input = { project: string; tag: string; name?: string; description?: string; ref?: string };
type Output = { url: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", `/api/v4/projects/${encodeURIComponent(input.project)}/releases`, { json: { tag_name: input.tag, name: input.name, description: input.description, ref: input.ref } });
  return { url: data._links?.self ?? null };
}
