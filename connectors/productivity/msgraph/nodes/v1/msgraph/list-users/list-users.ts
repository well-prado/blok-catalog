// msgraph/list-users@1: Lists the people of the Entra ID directory, a page at a time.
import { graph, type GraphCtx as Ctx, nextPage, pageOr } from "../lib/client.ts";

type Input = { filter?: string; limit?: number; cursor?: string };
type Output = {
  users: { id: string; userName: string; name: string; email: string | null; jobTitle: string | null; department: string | null; enabled: boolean | null }[];
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const person = (u: any) => ({
    id: u.id, userName: u.userPrincipalName, name: u.displayName ?? "", email: u.mail ?? null, jobTitle: u.jobTitle ?? null, department: u.department ?? null, enabled: u.accountEnabled ?? null,
  });
  const q = new URLSearchParams({ $select: "id,userPrincipalName,displayName,mail,jobTitle,department,accountEnabled", $top: String(input.limit ?? 100) });
  if (input.filter) q.set("$filter", input.filter);
  const { body } = await graph(ctx, "GET", pageOr(input.cursor, `/v1.0/users?${q}`));
  return { users: body.value.map(person), cursor: nextPage(body) };
}
