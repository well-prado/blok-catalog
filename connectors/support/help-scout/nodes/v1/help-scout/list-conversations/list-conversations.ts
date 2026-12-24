// help-scout/list-conversations@1: Lists conversations, the newest first, a page at a time.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  mailboxId?: number;
  status?: "active" | "all" | "closed" | "open" | "pending" | "spam";
  tag?: string;
  modifiedSince?: string;
  query?: string;
  page?: number;
};
type Output = {
  conversations: { id: string; number: number; subject: string; status: string; mailboxId: string; customerEmail: string | null; tags: string[]; createdAt: string }[];
  total: number;
  pages: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/v2/conversations", {
    query: { mailbox: input.mailboxId, status: input.status, tag: input.tag, modifiedSince: input.modifiedSince, query: input.query, page: input.page },
  });
  return {
    conversations: (data._embedded?.conversations ?? []).map((c: any) => ({
      id: String(c.id), number: c.number, subject: c.subject ?? "", status: c.status, mailboxId: String(c.mailboxId), customerEmail: c.primaryCustomer?.email ?? null,
      tags: (c.tags ?? []).map((t: any) => t.tag), createdAt: c.createdAt,
    })),
    total: data.page?.totalElements ?? 0, pages: data.page?.totalPages ?? 0,
  };
}
