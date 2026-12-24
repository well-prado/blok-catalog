// nextcloud/create-folder@1: Creates a folder; one that exists is conflict.
import { call, type Ctx, davPath } from "../lib/client.ts";

type Input = { path: string };
type Output = { path: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "MKCOL", davPath(ctx, input.path));
  return { path: input.path };
}
