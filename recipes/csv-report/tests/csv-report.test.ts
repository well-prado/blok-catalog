// The recipe ejected into a real app with the s3 connector, run under blokctl dev --workers against its fake: a
// signed-in user asks for a report, a queue job writes the CSV into the bucket, and the status answers a link.
import { Database } from "bun:sqlite";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { FAKE_ACCESS_KEY, FAKE_BUCKET, FAKE_SECRET, startFakeS3 } from "../../../connectors/storage/s3/fake/server";
import { eventually, hasBlokctl, recipeApp, type RecipeApp } from "../../../kit/blok-app";

const BOM = "\uFEFF";
// The fake keeps a body as decoded text, which drops a leading BOM: the BOM is seen in the bytes the PUT carried.
const HEADER = "date,description,category,amountCents\r\n";
const bytesOf = (text: string) => Buffer.byteLength(BOM + text);

describe.skipIf(!hasBlokctl)("csv-report", () => {
  const s3 = startFakeS3();
  let app: RecipeApp;
  beforeAll(async () => {
    app = await recipeApp("csv-report", {
      connections: {
        s3: {
          provider: "s3",
          fields: { accessKeyId: FAKE_ACCESS_KEY, secretAccessKey: FAKE_SECRET, bucket: FAKE_BUCKET, region: "us-east-1", endpoint: s3.url },
        },
      },
      workers: true,
    });
  }, 60_000);
  afterAll(() => {
    app?.stop();
    s3.stop();
  });

  const call = async (method: string, path: string, user: string) => {
    const res = await fetch(`${app.url}${path}`, { method, headers: { authorization: `Bearer dev:${user}` } });
    return { status: res.status, body: await res.json() };
  };
  let n = 0;
  const seed = (owner: string, entries: [string, string, string | null, number][]) => {
    const db = new Database(join(app.dir, ".blok/dev.sqlite"));
    db.run("PRAGMA busy_timeout = 5000"); // the app may be writing
    try {
      const insert = db.prepare("INSERT INTO entries (id, owner_id, occurred_at, description, category, amount_cents) VALUES (?, ?, ?, ?, ?, ?)");
      db.transaction(() => entries.forEach((e) => insert.run(`e${++n}`, owner, ...e)))();
    } finally {
      db.close();
    }
  };
  const settled = (user: string, id: string, ms = 15_000) =>
    eventually(async () => {
      const { body } = await call("GET", `/reports/${id}`, user);
      return ["ready", "failed"].includes(body.status) && body;
    }, ms);

  test("the user's rows become a CSV in the bucket, and the ready report answers an expiring link", async () => {
    seed("ana", [
      ["2026-12-02", "Almoço, cliente", "food", 4590],
      ["2026-12-01", "Táxi", null, 2300],
      ["2026-12-03", "=HYPERLINK(\"http://evil\")", "other", 100],
    ]);
    seed("bia", [["2026-12-01", "Not Ana's", "food", 1]]);
    const asked = await call("POST", "/reports", "ana");
    const id = asked.body.id;
    expect(asked.status).toBe(202);
    expect(id).toMatch(/^rpt_/);
    expect(asked.body.status).toBe("queued");

    const report = await settled("ana", id);
    expect(report).toMatchObject({ status: "ready", rowCount: 3 });
    const csv = s3.objects.get(`reports/ana/${id}.csv`)!;
    expect(csv.type).toContain("text/csv");
    const expected =
      HEADER +
      `2026-12-01,Táxi,,2300\r\n` +
      `2026-12-02,"Almoço, cliente",food,4590\r\n` +
      `2026-12-03,"'=HYPERLINK(""http://evil"")",other,100\r\n`;
    expect(csv.body).toBe(expected);
    const [put] = s3.requestsTo(`/${FAKE_BUCKET}/reports/ana/${id}.csv`, "PUT");
    expect(Number(put!.headers.get("content-length"))).toBe(bytesOf(expected));
    const link = new URL(report.downloadUrl);
    expect(link.pathname).toBe(`/${FAKE_BUCKET}/reports/ana/${id}.csv`);
    expect(link.searchParams.get("X-Amz-Expires")).toBe("600");
    expect(link.searchParams.get("X-Amz-Credential")).toStartWith(`${FAKE_ACCESS_KEY}/`);
    expect(typeof report.downloadExpiresAt).toBe("string");
  }, 20_000);

  test("a report is queued once, polled while it is not ready, and seen only by its owner", async () => {
    const { body } = await call("POST", "/reports", "carla");
    const first = await call("GET", `/reports/${body.id}`, "carla");
    expect(["queued", "running", "ready"]).toContain(first.body.status);
    if (first.body.status !== "ready") expect(first.body).not.toHaveProperty("downloadUrl");
    expect((await settled("carla", body.id)).rowCount).toBe(0); // no rows: a CSV with the header only
    expect(s3.objects.get(`reports/carla/${body.id}.csv`)!.body).toBe(HEADER);
    expect((await call("GET", `/reports/${body.id}`, "intruder")).status).toBe(404);
    expect((await call("GET", "/reports/rpt_nope", "carla")).status).toBe(404);
    expect((await fetch(`${app.url}/reports`, { method: "POST" })).status).toBe(401);
  }, 20_000);

  test("while the bucket is down the build is retried until the report is ready", async () => {
    seed("outage", [["2026-12-01", "x", null, 1]]);
    s3.script({ method: "PUT", path: `/${FAKE_BUCKET}/reports/outage/*`, status: 500, times: 2 });
    const { body } = await call("POST", "/reports", "outage");
    expect(await settled("outage", body.id, 30_000)).toMatchObject({ status: "ready", rowCount: 1 });
    expect(s3.requestsTo(`/${FAKE_BUCKET}/reports/outage/${body.id}.csv`, "PUT").length).toBeGreaterThanOrEqual(3);
  }, 40_000);

  test("a bucket that refuses the write marks the report failed, with no link", async () => {
    s3.script({ method: "PUT", path: `/${FAKE_BUCKET}/reports/refused/*`, status: 403, body: undefined, times: 10 });
    const { body } = await call("POST", "/reports", "refused");
    const report = await settled("refused", body.id);
    expect(report.status).toBe("failed");
    expect(report).not.toHaveProperty("downloadUrl");
  }, 20_000);
});
