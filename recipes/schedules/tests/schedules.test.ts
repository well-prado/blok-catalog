// The recipe ejected into a real app under blokctl dev --workers. The last test is the promise it makes: thousands of
// schedules, the server killed (kill -9) again and again while it fires them, and every time of every schedule fired
// once. SCHEDULES_DB=postgres://.. (an empty database) runs it there instead of on SQLite.
import { Database } from "bun:sqlite";
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { SQL } from "bun";
import { eventually, hasBlokctl, recipeApp, type RecipeApp } from "../../../kit/blok-app";

setDefaultTimeout(170_000);
const MINUTE = 60_000;
const DB = Bun.env.SCHEDULES_DB;

describe.skipIf(!hasBlokctl)("schedules", () => {
  let app: RecipeApp;
  let rows: (sql: string) => Promise<Record<string, unknown>[]>;
  beforeAll(async () => {
    app = await recipeApp("schedules", {
      workers: true,
      db: DB,
      edit: (dir) => {
        // Every second instead of every minute, and a log with no key, which would show a time fired twice.
        const tick = join(dir, "workflows/v1/schedules/tick/tick.json");
        const wf = JSON.parse(readFileSync(tick, "utf8"));
        wf.trigger.cron.schedule = "* * * * * *";
        writeFileSync(tick, JSON.stringify(wf));
        mkdirSync(join(dir, "migrations"), { recursive: true });
        writeFileSync(join(dir, "migrations/0099_fire_log.sql"), "CREATE TABLE fire_log (schedule_id TEXT NOT NULL, at_ms BIGINT NOT NULL, data TEXT NOT NULL);");
        writeFileSync(join(dir, "queries/schedules/fired.sql"), "INSERT INTO fire_log (schedule_id, at_ms, data) VALUES (:schedule, :at, :data)");
      },
    });
    if (DB) {
      const sql = new SQL(DB);
      rows = (text) => sql.unsafe(text);
    } else {
      const sqlite = new Database(join(app.dir, ".blok/dev.sqlite"));
      sqlite.run("PRAGMA busy_timeout = 20000");
      rows = async (text) => sqlite.query(text).all() as Record<string, unknown>[];
    }
  });
  afterAll(() => app?.stop());

  const call = async (method: string, path: string, user: string, body?: unknown) => {
    const headers = { "content-type": "application/json", authorization: `Bearer dev:${user}` };
    const res = await fetch(`${app.url}${path}`, { method, headers, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  const count = async (sql: string) => Number(Object.values((await rows(sql))[0])[0]);

  test("a schedule is due at its next time in its own time zone", async () => {
    const made = await call("POST", "/schedules", "ana", { name: "report", cron: "0 9 * * 1-5", timezone: "America/Sao_Paulo", data: { kind: "daily" } });
    expect(made.status).toBe(201);
    expect(made.body.dueMs).toBeGreaterThan(Date.now());
    const hour = new Date(made.body.dueMs).toLocaleString("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
    expect(hour).toBe("09:00");
    expect((await call("GET", "/schedules", "ana")).body.schedules.map((s: { name: string }) => s.name)).toEqual(["report"]);
  });

  test("a wrong schedule or time zone is refused, and says why", async () => {
    const wrong = await call("POST", "/schedules", "ana", { name: "x", cron: "61 * * * *" });
    expect(wrong.status).toBe(422);
    expect(JSON.stringify(wrong.body)).toContain("minute 61 is outside 0-59");
    expect((await call("POST", "/schedules", "ana", { name: "x", cron: "0 0 * * *", timezone: "Mars/Base" })).status).toBe(422);
    expect((await call("POST", "/schedules", "ana", { name: "x", cron: "0 0 30 2 *" })).status).toBe(422);
  });

  test("only its owner changes, pauses or deletes it", async () => {
    const { id } = (await call("POST", "/schedules", "ana", { name: "mine", cron: "0 0 1 1 *" })).body;
    const paused = { name: "mine", cron: "0 0 1 1 *", active: false };
    expect((await call("PUT", `/schedules/${id}`, "bia", paused)).status).toBe(404);
    expect((await call("DELETE", `/schedules/${id}`, "bia")).status).toBe(404);
    expect((await call("PUT", `/schedules/${id}`, "ana", paused)).body.active).toBe(0);
    expect((await call("DELETE", `/schedules/${id}`, "ana")).status).toBe(200);
    expect((await call("GET", "/schedules", "ana")).body.schedules).toHaveLength(1);
  });

  test("thousands fire every time once, with the server killed while it fires them", async () => {
    const N = 3_000;
    // Due every minute since three minutes ago, one in ten only for the latest time, and one with a wrong cron.
    const first = Math.floor(Date.now() / MINUTE) * MINUTE - 2 * MINUTE;
    const value = (i: number) => {
      const cron = i === 0 ? "often" : "* * * * *";
      return `('s${i}', 'load', 's${i}', '${cron}', 'UTC', '${i % 10 === 5 ? "latest" : "all"}', '{"i":${i}}', ${first}, 'now')`;
    };
    await rows(
      `INSERT INTO schedules (id, owner_id, name, cron, timezone, missed, data, due_ms, created_at) VALUES ${Array.from({ length: N }, (_, i) => value(i)).join(",")}`,
    );
    let [kills, midway] = [0, 0]; // kills, and those that found fires under way
    const until = Date.now() + 150_000;
    const left = () => count(`SELECT COUNT(*) FROM schedules WHERE owner_id = 'load' AND due_ms <= ${first + 2 * MINUTE}`);
    const queued = () => count("SELECT COUNT(*) FROM blok_dispatch WHERE queue = 'schedule-fired' AND status <> 'completed'");
    while ((kills < 8 || (await left()) > 0) && Date.now() < until) {
      await Bun.sleep(150 + Math.random() * 900);
      if (kills < 8) {
        if ((await left()) > 0 || (await queued()) > 0) midway++;
        await app.crash();
        kills++;
      }
    }
    expect(await left()).toBe(0);
    expect(midway).toBeGreaterThan(3);
    // No more times: what is queued drains, and then every schedule has fired each of its times, from the first to the
    // one before its next.
    await rows("UPDATE schedules SET active = 0 WHERE owner_id = 'load' RETURNING id");
    await eventually(async () => (await queued()) === 0, 120_000);
    const wrong = await rows(`SELECT s.id, s.missed, s.due_ms, COUNT(f.at_ms) AS fires, COUNT(DISTINCT f.at_ms) AS times, MIN(f.at_ms) AS first
      FROM schedules s LEFT JOIN fire_log f ON f.schedule_id = s.id WHERE s.owner_id = 'load' AND s.id <> 's0' GROUP BY s.id, s.missed, s.due_ms
      HAVING COUNT(f.at_ms) <> COUNT(DISTINCT f.at_ms)
        OR (s.missed = 'all' AND (COUNT(f.at_ms) <> (s.due_ms - ${first}) / ${MINUTE} OR MIN(f.at_ms) <> ${first}))
        OR (s.missed = 'latest' AND COUNT(f.at_ms) < 1)`);
    expect(wrong).toEqual([]);
    const fires = await count("SELECT COUNT(*) FROM fire_log");
    expect(fires).toBeGreaterThan(N * 2.5);
    console.log(`${fires} times of ${N} schedules fired once, over ${kills} kill -9 (${midway} with fires under way)`);
    const [bad] = await rows("SELECT due_ms, error FROM schedules WHERE id = 's0'");
    expect(bad).toMatchObject({ due_ms: null, error: expect.stringContaining("Not a schedule") });
  });
});
