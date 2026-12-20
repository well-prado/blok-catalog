// Every node answers each refused HTTP status with its common code (STANDARD.md), in the service's words.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { startFakeSupabase } from "../fake/server";
import insert from "../nodes/v1/supabase/insert/insert";
import select from "../nodes/v1/supabase/select/select";
import storageUpload from "../nodes/v1/supabase/storage-upload/storage-upload";
import upsert from "../nodes/v1/supabase/upsert/upsert";
import { ctxFor } from "./helpers";

const fake = startFakeSupabase();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());
const ctx = ctxFor(fake.url);

const STATUSES = [
  [400, "invalid_input"],
  [422, "invalid_input"],
  [401, "unauthorized"],
  [403, "forbidden"],
  [404, "not_found"],
  [409, "conflict"],
  [406, "provider_rejected"],
  [429, "rate_limited"],
  [503, "upstream_unavailable"],
] as const;

const NODES: [string, string, () => Promise<unknown>][] = [
  ["supabase/insert@1", "/rest/v1/todos", () => insert({ table: "todos", rows: [{ title: "x" }] }, ctx())],
  ["supabase/select@1", "/rest/v1/todos", () => select({ table: "todos" }, ctx())],
  ["supabase/upsert@1", "/rest/v1/todos", () => upsert({ table: "todos", rows: [{ id: 1, title: "x" }] }, ctx())],
  ["supabase/storage-upload@1", "/storage/v1/object/avatars/a.txt", () => storageUpload({ bucket: "avatars", path: "a.txt", content: "x" }, ctx())],
];

for (const [id, path, run] of NODES)
  test(`${id}: each status answers its common code`, async () => {
    for (const [status, code] of STATUSES) {
      fake.script({ path, status, body: { message: `said ${status}`, code: "PGRST000" }, times: 2 });
      const e: any = await run().then(() => null, (e) => e);
      expect([status, e?.code]).toEqual([status, code]);
      expect(e.message).toContain(`said ${status}`);
      fake.reset();
    }
  });
