// bamboohr/create-employee@1: Adds an employee.
// BambooHR takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  firstName: string;
  lastName: string;
  workEmail?: string;
  jobTitle?: string;
  department?: string;
  hireDate?: string;
};
type Output = { status: "created" | "maybe_created"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data, headers } = await call(ctx, "POST", "/api/v1/employees", { json: input, write: true });
  return { status: "created", id: String(data?.id ?? headers.get("location")?.split("/").pop() ?? "") };
}
