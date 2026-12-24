// bamboohr/request-time-off@1: Asks for time off for an employee.
// BambooHR takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  employeeId: string;
  start: string;
  end: string;
  timeOffTypeId: string;
  approved?: boolean;
  note?: string;
};
type Output = { status: "created" | "maybe_created"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "PUT", `/api/v1/employees/${encodeURIComponent(input.employeeId)}/time_off/request`, {
    json: {
      status: input.approved ? "approved" : "requested", start: input.start, end: input.end, timeOffTypeId: input.timeOffTypeId,
      notes: input.note === undefined ? undefined : [{ from: "employee", note: input.note }],
    },
    write: true,
  });
  return { status: "created", id: String(data.id) };
}
