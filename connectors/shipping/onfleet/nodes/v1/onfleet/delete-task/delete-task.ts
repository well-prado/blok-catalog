// onfleet/delete-task@1: Deletes a task no driver has started.
import { call, type Ctx } from "../lib/client.ts";

type Input = { id: string };
type Output = { deleted: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "DELETE", `/tasks/${encodeURIComponent(input.id)}`);
  return { deleted: true };
}
