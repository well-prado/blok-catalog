// bamboohr/list-employees@1: Reads the company's directory.
import { call, type Ctx } from "../lib/client.ts";

type Input = {  };
type Output = {
  employees: { id: string; name: string; jobTitle: string | null; department: string | null; email: string | null }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/api/v1/employees/directory");
  return {
    employees: data.employees.map((x: any) => ({ id: String(x.id), name: x.displayName ?? "", jobTitle: x.jobTitle ?? null, department: x.department ?? null, email: x.workEmail ?? null })),
  };
}
