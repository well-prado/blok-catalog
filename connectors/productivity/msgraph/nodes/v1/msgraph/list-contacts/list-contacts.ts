// msgraph/list-contacts@1: Lists the contacts of an Outlook address book, by name.
import { graph, mailbox, type GraphCtx as Ctx, nextPage, pageOr } from "../lib/client.ts";

type Input = { user?: string; search?: string; limit?: number; cursor?: string };
type Output = {
  contacts: { id: string; name: string; emails: string[]; phones: string[]; company: string; jobTitle: string }[];
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const q = new URLSearchParams({ $top: String(input.limit ?? 50), $orderby: "displayName" });
  if (input.search) q.set("$filter", `startswith(displayName,'${input.search.replaceAll("'", "''")}')`);
  const { body } = await graph(ctx, "GET", pageOr(input.cursor, `${mailbox(ctx, input.user)}/contacts?${q}`));
  const contacts = body.value.map((c: any) => ({
    id: c.id, name: c.displayName ?? "", emails: (c.emailAddresses ?? []).map((x: any) => x.address), company: c.companyName ?? "", jobTitle: c.jobTitle ?? "",
    phones: [c.mobilePhone, ...(c.businessPhones ?? []), ...(c.homePhones ?? [])].filter(Boolean),
  }));
  return { contacts, cursor: nextPage(body) };
}
