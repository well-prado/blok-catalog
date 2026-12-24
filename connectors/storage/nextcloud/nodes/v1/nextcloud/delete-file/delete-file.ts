// nextcloud/delete-file@1: Moves a file or a folder to the trash.
import { call, type Ctx, davPath } from "../lib/client.ts";

type Input = { path: string };
type Output = { deleted: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "DELETE", davPath(ctx, input.path));
  return { deleted: true };
}
