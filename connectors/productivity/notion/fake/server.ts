// A fake Notion API (create page, query database, update page; Notion-Version 2022-06-28) on the shared fake-http kit.
// Run alone: bun fake/server.ts   (prints its URL and token: bind them as the notion connection's apiBase and token)
// Errors follow Notion's documented shape: {object: "error", status, code, message}; 429 carries Retry-After.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_TOKEN = "secret_fake-notion-token";
export const FAKE_DB = "d9824bdc-8445-4327-be8b-5b47500af6ce";
export const COLUMNS = ["Name", "Status", "Score"]; // the fake database's properties
export const CREATED = "2026-01-01T00:00:00.000Z";
export const EDITED = "2026-01-02T00:00:00.000Z";

const error = (status: number, code: string, message: string, headers?: HeadersInit) =>
  Response.json({ object: "error", status, code, message }, { status, headers });
const notFound = (what: string, id: string) =>
  error(404, "object_not_found", `Could not find ${what} with ID: ${id}. Make sure the relevant pages and databases are shared with your integration.`);
const sameId = (a: unknown, b: string) => String(a).replaceAll("-", "") === b.replaceAll("-", "");

export function startFakeNotion() {
  const pages = new Map<string, any>();
  let limited: string | null = null;
  const http = startFakeHttp((req) => {
    if (limited !== null) {
      const after = limited;
      limited = null;
      return error(429, "rate_limited", "You have been rate limited. Please try again in a few minutes.", { "retry-after": after });
    }
    if (req.headers.get("authorization") !== `Bearer ${FAKE_TOKEN}`) return error(401, "unauthorized", "API token is invalid.");
    if (!req.headers.get("notion-version"))
      return error(400, "missing_version", "Notion-Version header failed validation: Notion-Version header should be defined, instead was `undefined`.");
    const body = req.body ?? {};
    const unknown = Object.keys(body.properties ?? {}).find((k) => !COLUMNS.includes(k));
    if (unknown) return error(400, "validation_error", `${unknown} is not a property that exists.`);

    if (req.method === "POST" && req.path === "/v1/pages") {
      const db = body.parent?.database_id;
      if (!sameId(db, FAKE_DB)) return notFound("database", String(db));
      if ((body.children?.length ?? 0) > 100)
        return error(400, "validation_error", `body failed validation: body.children.length should be ≤ \`100\`, instead was \`${body.children.length}\`.`);
      const id = crypto.randomUUID();
      const page = {
        object: "page",
        id,
        created_time: CREATED,
        last_edited_time: CREATED,
        archived: false,
        in_trash: false,
        parent: { type: "database_id", database_id: FAKE_DB },
        properties: { ...body.properties },
        url: `https://www.notion.so/${id.replaceAll("-", "")}`,
      };
      pages.set(id, page);
      return Response.json(page);
    }

    const query = /^\/v1\/databases\/([^/]+)\/query$/.exec(req.path);
    if (req.method === "POST" && query) {
      if (!sameId(query[1], FAKE_DB)) return notFound("database", query[1]!);
      const size = body.page_size ?? 100;
      if (!Number.isInteger(size) || size < 1 || size > 100)
        return error(400, "validation_error", `body failed validation: body.page_size should be ≤ \`100\`, instead was \`${size}\`.`);
      if (body.filter !== undefined && (typeof body.filter !== "object" || Array.isArray(body.filter)))
        return error(400, "validation_error", "body failed validation: body.filter should be an object.");
      // shortcut: the fake forwards filter and sorts unread and answers pages in creation order.
      const all = [...pages.values()];
      const start = body.start_cursor === undefined ? 0 : all.findIndex((p) => p.id === body.start_cursor);
      if (start < 0) return error(400, "validation_error", `start_cursor provided is invalid: ${body.start_cursor}`);
      const hasMore = start + size < all.length;
      return Response.json({
        object: "list",
        results: all.slice(start, start + size),
        next_cursor: hasMore ? all[start + size].id : null,
        has_more: hasMore,
        type: "page_or_database",
        page_or_database: {},
      });
    }

    const patch = /^\/v1\/pages\/([^/]+)$/.exec(req.path);
    if (req.method === "PATCH" && patch) {
      const page = [...pages.values()].find((p) => sameId(p.id, patch[1]!));
      if (!page) return notFound("page", patch[1]!);
      if (page.archived && body.archived !== false)
        return error(400, "validation_error", "Can't edit block that is archived. You must unarchive the block before editing.");
      Object.assign(page.properties, body.properties);
      if (typeof body.archived === "boolean") page.archived = page.in_trash = body.archived;
      page.last_edited_time = EDITED;
      return Response.json(page);
    }
    return error(400, "invalid_request_url", "Invalid request URL.");
  });
  return {
    ...http,
    pages,
    limit: (retryAfter: number) => void (limited = String(retryAfter)), // the next request answers 429
    reset: () => {
      http.reset();
      pages.clear();
      limited = null;
    },
  };
}

if (import.meta.main) {
  const fake = startFakeNotion();
  console.log(`fake Notion on ${fake.url}  (token: ${FAKE_TOKEN}, database: ${FAKE_DB})`);
}
