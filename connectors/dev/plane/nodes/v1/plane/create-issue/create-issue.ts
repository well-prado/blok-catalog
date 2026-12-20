// plane/create-issue@1: creates a work item (issue) in a Plane project
// (POST /api/v1/workspaces/{slug}/projects/{project_id}/issues/).
// The API key comes only from the step's `plane` connection. The issue carries external_id (input externalId, else
// ctx.stepKey) and external_source (default "blok"): Plane refuses a second issue with the same pair with a 409 that
// names the first one, so a retried or replayed step answers status existing with that id, never a duplicate.
import { checkIds, checkSlug, fail, plane, textToHtml, type Ctx } from "../lib/client.ts";

type Input = {
  workspaceSlug: string;
  projectId: string;
  name: string;
  description?: string;
  descriptionHtml?: string;
  state?: string;
  labels?: string[];
  assignees?: string[];
  priority?: "urgent" | "high" | "medium" | "low" | "none";
  parent?: string;
  startDate?: string;
  targetDate?: string;
  externalId?: string;
  externalSource?: string;
};
type Output = { status: "created" | "existing"; id?: string; sequenceId?: number; externalId?: string };

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const api = plane(ctx);
  checkSlug(input.workspaceSlug);
  checkIds({ projectId: input.projectId, state: input.state, labels: input.labels, assignees: input.assignees, parent: input.parent });
  if (!input.name?.trim()) throw fail("invalid_input", "name is empty");
  for (const [k, v] of [["startDate", input.startDate], ["targetDate", input.targetDate]] as const)
    if (v !== undefined && !DATE.test(v)) throw fail("invalid_input", `${k} must be YYYY-MM-DD`);

  const externalId = input.externalId ?? ctx.stepKey ?? undefined;
  const body = {
    name: input.name,
    description_html: input.descriptionHtml ?? (input.description ? textToHtml(input.description) : undefined),
    state: input.state,
    labels: input.labels,
    assignees: input.assignees,
    priority: input.priority,
    parent: input.parent,
    start_date: input.startDate,
    target_date: input.targetDate,
    external_id: externalId,
    external_source: externalId ? (input.externalSource ?? "blok") : undefined,
  };
  const path = `/api/v1/workspaces/${encodeURIComponent(input.workspaceSlug)}/projects/${input.projectId}/issues/`;
  const res = await api.post(path, body, "issue");
  if (res.status === 409) {
    // Already made with this external id: Plane names it in "id".
    if (!externalId) throw fail("conflict", String(res.body?.error ?? "Plane refused the issue as a duplicate"));
    return { status: "existing", id: typeof res.body?.id === "string" ? res.body.id : undefined, externalId };
  }
  if (!res.body?.id) throw fail("upstream_unavailable", "Plane answered without an issue id; a retry finds the issue if it was made");
  return {
    status: "created",
    id: String(res.body.id),
    sequenceId: typeof res.body.sequence_id === "number" ? res.body.sequence_id : undefined,
    externalId,
  };
}
