// A project's webhooks, as ensure-webhook@1 and delete-webhook@1 read and write them.
import { call, connection, type Ctx } from "./client.ts";
import type { Service } from "./registration.ts";

// What can be asked for, and GitLab's field for it. All are always sent: one left out would keep its old value, and
// push is on when nothing is said.
const FIELDS = {
  push: "push_events", tag_push: "tag_push_events", issues: "issues_events", confidential_issues: "confidential_issues_events",
  comments: "note_events", confidential_comments: "confidential_note_events", merge_requests: "merge_requests_events", jobs: "job_events",
  pipelines: "pipeline_events", wiki: "wiki_page_events", deployments: "deployment_events", releases: "releases_events",
};
export type Event = keyof typeof FIELDS;

export const webhooks = (ctx: Ctx, where: { project: string }, ask?: { url: string; events: Event[] }): Service => {
  const path = `/api/v4/projects/${encodeURIComponent(where.project)}/hooks`;
  const wanted = () => ({
    url: ask!.url, token: secretOf(ctx), enable_ssl_verification: true,
    ...Object.fromEntries(Object.entries(FIELDS).map(([event, field]) => [field, ask!.events.includes(event as Event)])),
  });
  return {
    list: async () => {
      const found: { id: string; url: string }[] = [];
      for (let page: number | null = 1; page; ) {
        const { data, headers } = await call(ctx, "GET", path, { query: { per_page: 100, page } });
        for (const h of data) found.push({ id: String(h.id), url: h.url });
        page = Number(headers.get("x-next-page")) || null;
      }
      return found;
    },
    create: async () => ({ id: String((await call(ctx, "POST", path, { json: wanted(), write: true })).data.id) }),
    update: async (h) => ({ id: String((await call(ctx, "PUT", `${path}/${h.id}`, { json: wanted() })).data.id) }),
    remove: (id) => call(ctx, "DELETE", `${path}/${encodeURIComponent(id)}`),
  };
};

export function secretOf(ctx: Ctx): string {
  const secret = connection(ctx).webhookSecret;
  if (!secret) throw new Error("the gitlab connection has no webhookSecret field: a webhook without one can be forged");
  return secret;
}
