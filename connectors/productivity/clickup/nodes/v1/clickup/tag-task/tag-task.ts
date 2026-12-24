// clickup/tag-task@1: Puts a tag of the space on a task, or takes it off.
import { call, type Ctx } from "../lib/client.ts";

type Input = { taskId: string; tag: string; remove?: boolean };
type Output = { status: "tagged" | "untagged" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, input.remove ? "DELETE" : "POST", `/task/${encodeURIComponent(input.taskId)}/tag/${encodeURIComponent(input.tag)}`);
  return { status: input.remove ? "untagged" : "tagged" };
}
