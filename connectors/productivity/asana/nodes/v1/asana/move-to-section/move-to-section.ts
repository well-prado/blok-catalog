// asana/move-to-section@1: Puts a task in a section: a column of the board.
import { call, type Ctx } from "../lib/client.ts";

type Input = { taskId: string; sectionId: string };
type Output = { status: "moved" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "POST", `/sections/${encodeURIComponent(input.sectionId)}/addTask`, { json: { data: { task: input.taskId } } });
  return { status: "moved" };
}
