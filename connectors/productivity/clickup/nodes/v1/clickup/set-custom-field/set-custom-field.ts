// clickup/set-custom-field@1: Sets a custom field of a task, or empties it.
import { call, type Ctx } from "../lib/client.ts";

type Input = { taskId: string; fieldId: string; value?: unknown };
type Output = { status: "set" | "cleared" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const path = `/task/${encodeURIComponent(input.taskId)}/field/${encodeURIComponent(input.fieldId)}`;
  const clear = input.value === undefined || input.value === null;
  await call(ctx, clear ? "DELETE" : "POST", path, clear ? {} : { json: { value: input.value } });
  return { status: clear ? "cleared" : "set" };
}
