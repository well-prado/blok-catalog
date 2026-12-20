// plane/comment@1: comments on a Plane work item
// (POST /api/v1/workspaces/{slug}/projects/{project_id}/issues/{issue_id}/comments/).
// The API key comes only from the step's `plane` connection. The comment carries external_id (input externalId, else
// ctx.stepKey) and external_source: Plane refuses a second comment with the same pair with a 409, so a retried or
// replayed step answers status existing, never a duplicate.
import { checkIds, checkSlug, fail, plane, textToHtml, type Ctx } from "../lib/client.ts";

type Input = {
  workspaceSlug: string;
  projectId: string;
  issueId: string;
  text?: string;
  commentHtml?: string;
  access?: "INTERNAL" | "EXTERNAL";
  externalId?: string;
  externalSource?: string;
};
type Output = { status: "created" | "existing"; id?: string; externalId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const api = plane(ctx);
  checkSlug(input.workspaceSlug);
  checkIds({ projectId: input.projectId, issueId: input.issueId });
  const html = input.commentHtml?.trim() ? input.commentHtml : input.text?.trim() ? textToHtml(input.text) : "";
  if (!html) throw fail("invalid_input", "give text or commentHtml");

  const externalId = input.externalId ?? ctx.stepKey ?? undefined;
  const body = {
    comment_html: html,
    access: input.access,
    external_id: externalId,
    external_source: externalId ? (input.externalSource ?? "blok") : undefined,
  };
  const path = `/api/v1/workspaces/${encodeURIComponent(input.workspaceSlug)}/projects/${input.projectId}/issues/${input.issueId}/comments/`;
  const res = await api.post(path, body, "comment");
  if (res.status === 409) {
    if (!externalId) throw fail("conflict", String(res.body?.error ?? "Plane refused the comment as a duplicate"));
    return { status: "existing", id: typeof res.body?.id === "string" ? res.body.id : undefined, externalId };
  }
  if (!res.body?.id) throw fail("upstream_unavailable", "Plane answered without a comment id; a retry finds the comment if it was made");
  return { status: "created", id: String(res.body.id), externalId };
}
