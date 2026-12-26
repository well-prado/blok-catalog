// A Workspace's webhooks made with this token, as ensure-webhook@1 and delete-webhook@1 read and write them.
import { call, type Ctx, fail } from "./client.ts";
import type { Service } from "./registration.ts";

export type Place = { spaceId?: string; folderId?: string; listId?: string; taskId?: string };

const made = (h: any) => {
  if (typeof h?.secret !== "string" || !h.secret) throw fail("upstream_unavailable", "ClickUp answered a webhook without its secret");
  return { id: String(h.id), secret: h.secret as string };
};

export const webhooks = (ctx: Ctx, teamId: string, ask?: { url: string; events: string[] } & Place): Service => {
  const events = () => (ask!.events.includes("*") ? "*" : ask!.events);
  const place = () => ({ space_id: ask!.spaceId, folder_id: ask!.folderId, list_id: ask!.listId, task_id: ask!.taskId });
  const same = (h: any) => !ask || Object.entries(place()).every(([k, v]) => String(h[k] ?? "") === (v ?? ""));
  return {
    // A webhook of another space or list at the same url is another webhook: the place cannot change.
    list: async () =>
      (await call(ctx, "GET", `/team/${encodeURIComponent(teamId)}/webhook`)).data.webhooks
        .filter(same).map((h: any) => ({ id: String(h.id), url: h.endpoint })),
    create: async () => made((await call(ctx, "POST", `/team/${encodeURIComponent(teamId)}/webhook`, { json: { endpoint: ask!.url, events: events(), ...place() }, write: true })).data.webhook),
    update: async (h) => made((await call(ctx, "PUT", `/webhook/${h.id}`, { json: { endpoint: ask!.url, events: events(), status: "active" } })).data.webhook),
    remove: (id) => call(ctx, "DELETE", `/webhook/${encodeURIComponent(id)}`),
  };
};
