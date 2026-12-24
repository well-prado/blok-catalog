// bamboohr/list-time-off@1: Lists the time off requests between two days.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  start: string;
  end: string;
  status?: "approved" | "denied" | "superseded" | "requested" | "canceled";
  employeeId?: string;
};
type Output = {
  requests: { id: string; employeeId: string; name: string; start: string; end: string; type: string; status: string; amount: number; unit: string }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/api/v1/time_off/requests", { query: { start: input.start, end: input.end, status: input.status, employeeId: input.employeeId } });
  return {
    requests: data.map((x: any) => ({
      id: String(x.id), employeeId: String(x.employeeId), name: x.name, start: x.start, end: x.end, type: x.type?.name ?? "", status: x.status?.status ?? "",
      amount: Number(x.amount?.amount ?? 0), unit: x.amount?.unit ?? "days",
    })),
  };
}
