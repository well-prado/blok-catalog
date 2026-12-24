// zendesk/list-comments@1: Reads a ticket's conversation, the oldest first.
import { call, type Ctx, ticketPath } from "../lib/client.ts";

type Input = { ticketId: number; limit?: number; cursor?: string };
type Output = {
  comments: { id: number; authorId: number; text: string; html: string; public: boolean; createdAt: string; attachments: { name: string; url: string; contentType: string }[] }[];
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `${ticketPath(input.ticketId)}/comments.json`, { query: { "page[size]": input.limit ?? 100, "page[after]": input.cursor } });
  const comments = data.comments.map((c: any) => ({
    id: c.id, authorId: c.author_id, text: c.plain_body ?? c.body ?? "", html: c.html_body ?? "", public: Boolean(c.public), createdAt: c.created_at,
    attachments: (c.attachments ?? []).map((f: any) => ({ name: f.file_name, url: f.content_url, contentType: f.content_type ?? "" })),
  }));
  return { comments, cursor: data.meta?.has_more ? data.meta.after_cursor : null };
}
