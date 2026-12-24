// zendesk/update-ticket@1: Answers a ticket, notes something only agents see, or changes its status, owner,
// priority or tags.
import { call, fail, type Ctx, ticketOf, ticketPath } from "../lib/client.ts";

type Input = {
  ticketId: number;
  comment?: string;
  commentHtml?: string;
  internal?: boolean;
  authorId?: number;
  status?: "open" | "pending" | "hold" | "solved" | "closed";
  priority?: "urgent" | "high" | "normal" | "low";
  assigneeId?: number;
  groupId?: number;
  addTags?: string[];
  customFields?: { id: number; value: unknown }[];
};
type Output = {
  status: "updated" | "maybe_updated";
  ticket: { ticketId: number; subject: string; description: string; status: string; priority: string | null; type: string | null; requesterId: number; assigneeId: number | null; groupId: number | null; tags: string[]; createdAt: string; updatedAt: string; url: string } | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((input.comment ?? input.commentHtml) !== undefined && (ctx.stepStarts ?? 1) > 1) return { status: "maybe_updated", ticket: null };
  const said = input.commentHtml !== undefined ? { html_body: input.commentHtml } : input.comment !== undefined ? { body: input.comment } : undefined;
  const changes = {
    comment: said && { ...said, public: !input.internal, author_id: input.authorId }, status: input.status, priority: input.priority, assignee_id: input.assigneeId, group_id: input.groupId,
    additional_tags: input.addTags, custom_fields: input.customFields,
  };
  if (Object.values(changes).every((x) => x === undefined)) throw fail("invalid_input", "nothing to change was given");
  const { data } = await call(ctx, "PUT", `${ticketPath(input.ticketId)}.json`, { json: { ticket: changes }, write: Boolean(said) });
  return { status: "updated", ticket: ticketOf(ctx, data.ticket) };
}
