// dropbox/delete-file@1: Moves a file or a folder to Dropbox's trash.
import { call, type Ctx } from "../lib/client.ts";

type Input = { path: string };
type Output = { path: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/2/files/delete_v2", { json: { path: input.path } });
  return { path: data.metadata.path_display };
}
