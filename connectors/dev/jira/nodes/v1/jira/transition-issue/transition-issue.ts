// jira/transition-issue@1: Moves an issue to another status, by the status's or the transition's name. An issue
// already there stays, with no error.
import { call, fail, type Ctx, issuePath } from "../lib/client.ts";

type Input = { issueKey: string; to: string };
type Output = { moved: boolean; status: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const same = (name: unknown) => String(name ?? "").toLowerCase() === input.to.toLowerCase();
  const [now, { data }] = await Promise.all([
    call(ctx, "GET", issuePath(input.issueKey), { query: { fields: "status" } }),
    call(ctx, "GET", `${issuePath(input.issueKey)}/transitions`),
  ]);
  const status = now.data.fields.status.name;
  if (same(status)) return { moved: false, status };
  const way = data.transitions.find((t: any) => same(t.to?.name)) ?? data.transitions.find((t: any) => same(t.name));
  if (!way) throw fail("conflict", `${input.issueKey} can not go from ${status} to ${input.to}; it can go to: ${data.transitions.map((t: any) => t.to?.name).join(", ")}`);
  await call(ctx, "POST", `${issuePath(input.issueKey)}/transitions`, { json: { transition: { id: way.id } } });
  return { moved: true, status: way.to?.name ?? way.name };
}
