// A `listen` node in a real app (blokctl dev --workers) that is killed with kill -9 again and again right after the
// service answered, before or while the answer is stored: every item still runs, and runs once.
import { afterAll, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { catalogApp, eventually, hasBlokctl, type RecipeApp } from "./blok-app";
import { startFakeHttp } from "./fake-http";

const KILLS = 3;

describe.skipIf(!hasBlokctl)("a listener killed between the question and the store", () => {
  const log: any[] = []; // Drive's list of changes; a page token is a place in it
  let app: RecipeApp | undefined;
  let kills = 0;
  let killing: Promise<void> | undefined;
  const drive = startFakeHttp((req) => {
    if (req.path.endsWith("/startPageToken")) return Response.json({ startPageToken: String(log.length) });
    const at = Number(req.query.get("pageToken"));
    const answer = Response.json({ changes: log.slice(at), newStartPageToken: String(log.length) });
    if (log.length > at && kills < KILLS && !killing && app) {
      // 0, 4 and 8 ms after the answer: some before the store, some after it.
      setTimeout(() => (killing = app!.crash().then(() => (killing = undefined))), 4 * kills++);
    }
    return answer;
  });
  const make = () => log.push({ file: { id: `f${log.length}`, name: "a", mimeType: "text/plain", createdTime: new Date().toISOString(), parents: [], version: "1" } });
  afterAll(() => (app?.stop(), drive.stop()));

  test("nothing is lost and nothing runs twice", async () => {
    make(); // there before the app: not new
    app = await catalogApp(["connector", "google-drive"], {
      connections: { drive: { provider: "google", fields: { accessToken: "fake-token", apiBase: drive.url } } },
      workers: true,
      edit: (dir) => {
        const contract = join(dir, "nodes/v1/google-drive/listen/listen.contract.json");
        writeFileSync(contract, readFileSync(contract, "utf8").replace('"minimum": 10', '"minimum": 1'));
        const flow = {
          $schema: "../../../.blok/project-workflow.schema.json", name: "files/new", description: "Counts each new file.", version: "1.0.0",
          trigger: { stream: { name: "files", group: "app", maxAttempts: 10, source: { node: "google-drive/listen@1", inputs: { everySeconds: 1 }, connect: { drive: "drive" } } } },
          steps: [{ name: "count", node: "counter/incr@1", inputs: { key: "${request.body.id}" } }],
          result: { seen: "${count.value}" },
        };
        mkdirSync(join(dir, "workflows/v1/files"), { recursive: true });
        writeFileSync(join(dir, "workflows/v1/files/files.json"), JSON.stringify(flow));
      },
    });
    const db = join(app.dir, ".blok/dev.sqlite");
    const rows = (sql: string) => {
      const open = new Database(db, { readonly: true });
      try {
        return open.query(sql).all() as any[];
      } finally {
        open.close();
      }
    };
    await eventually(() => rows("SELECT cursor_json FROM blok_stream_sources").some((r) => r.cursor_json), 15_000);
    while (kills < KILLS) {
      const before = kills;
      for (let i = 0; i < 5; i++) make();
      await eventually(() => kills > before && !killing, 60_000);
      await killing;
    }
    make();
    const counted = () => rows("SELECT * FROM blok_counters");
    await eventually(() => counted().length >= log.length - 1, 60_000);
    await Bun.sleep(2_000);
    expect(counted()).toHaveLength(log.length - 1);
    expect(counted().every((r) => Number(r.total) === 1)).toBe(true);
  }, 240_000);
});
