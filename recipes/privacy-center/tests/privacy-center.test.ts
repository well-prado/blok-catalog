// The recipe ejected into a real app (with @blok/auth, @blok/audit and @blok/privacy), run under blokctl dev --workers.
// Users sign in with blokctl dev's `blok_session=dev:<id>` cookie; their @blok/auth rows are written straight into
// .blok/dev.sqlite, so the export and the erasure have an account to show and delete. Pages are asked for as an
// Inertia visit (X-Inertia: true), which answers the page object as JSON.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { eventually, hasBlokctl, recipeApp, type RecipeApp } from "../../../kit/blok-app";

describe.skipIf(!hasBlokctl)("privacy-center", () => {
  let app: RecipeApp;
  let db: Database;
  beforeAll(async () => {
    app = await recipeApp("privacy-center", {
      workers: true,
      // the setup step the README asks for: where a visitor who is not signed in goes
      edit: (dir) => {
        const file = join(dir, "blok.json");
        writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), inertia: { login: "/login" } }, null, 2));
      },
    });
    db = new Database(join(app.dir, ".blok/dev.sqlite"));
    db.run("PRAGMA busy_timeout = 5000");
    for (const [id, email] of [["ana", "ana@example.com"], ["bia", "bia@example.com"], ["caio", "caio@example.com"]]) {
      db.run("INSERT INTO blok_auth_users (id, email, password_hash, adapter, created_at) VALUES (?, ?, 'scrypt$x', 'sql', '2026-01-01T00:00:00Z')", [id, email]);
      db.run("INSERT INTO blok_auth_codes (id, email, code_hash, attempts, max_attempts, expires_at, created_at) VALUES (?, ?, 'h', 0, 5, 0, 0)", [`code-${id}`, email]);
    }
  }, 60_000);
  afterAll(() => {
    db?.close();
    app?.stop();
  });

  const cookie = (user: string | null, flash = "") => [user && `blok_session=dev:${user}`, flash].filter(Boolean).join("; ");
  const flashOf = (res: Response) => res.headers.get("set-cookie")?.match(/blok_flash=[^;]+/)?.[0] ?? "";
  // An Inertia visit to the page, carrying the flash cookie the previous answer set
  const page = async (user: string | null, flash = "") => {
    const res = await fetch(`${app.url}/privacy`, { headers: { "x-inertia": "true", cookie: cookie(user, flash) }, redirect: "manual" });
    return { status: res.status, location: res.headers.get("location"), body: res.status === 200 ? await res.json() : null };
  };
  // A form the page sends: answers 302 with the flash (or the form errors) in a cookie
  const post = async (user: string, path: string, body?: unknown) => {
    const res = await fetch(`${app.url}${path}`, {
      method: "POST",
      headers: { "x-inertia": "true", "content-type": "application/json", referer: `${app.url}/privacy`, cookie: cookie(user) },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "manual",
    });
    return { status: res.status, location: res.headers.get("location"), flash: flashOf(res) };
  };
  const visitAfter = async (user: string, sent: { flash: string }) => (await page(user, sent.flash)).body;
  const purpose = (props: any, name: string) => props.purposes.find((p: any) => p.purpose === name);
  const count = (sql: string, ...params: string[]) => (db.query(sql).get(...params) as { n: number }).n;

  test("a visitor who is not signed in is sent to the login page", async () => {
    expect(await page(null)).toMatchObject({ status: 302, location: "/login?returnTo=/privacy" });
    const res = await fetch(`${app.url}/privacy/center/export`, { method: "POST", headers: { "x-inertia": "true" }, redirect: "manual" });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");
    expect(count("SELECT COUNT(*) AS n FROM privacy_center_requests")).toBe(0);
  });

  test("the signed-in user sees the page: every purpose undecided, no requests", async () => {
    const { status, body } = await page("ana");
    expect(status).toBe(200);
    expect(body.component).toBe("Privacy/Center");
    expect(body.url).toBe("/privacy");
    expect(body.props).toMatchObject({ eraseGraceDays: 7, exportValidDays: 7, requests: [], errors: {} });
    expect(body.props.purposes.map((p: any) => p.purpose)).toEqual(["marketing.email", "analytics", "partners"]);
    expect(body.props.purposes.every((p: any) => p.state === "unset" && p.decidedAt === null)).toBe(true);
  });

  test("a consent is granted then revoked under the app's terms version, and the history is kept", async () => {
    const granted = await post("ana", "/privacy/center/consents", { purpose: "marketing.email", granted: true });
    expect(granted).toMatchObject({ status: 302, location: "/privacy" });
    const props = (await visitAfter("ana", granted)).props;
    expect(purpose(props, "marketing.email")).toMatchObject({ state: "granted", decidedTerms: "2026-01", outdated: 0 });
    expect(purpose(props, "analytics").state).toBe("unset");

    const revoked = await post("ana", "/privacy/center/consents", { purpose: "marketing.email", granted: false });
    const visit = await page("ana", revoked.flash);
    expect(visit.body.flash).toEqual({ success: "Your choice for marketing.email was saved." });
    expect(purpose(visit.body.props, "marketing.email").state).toBe("revoked");

    const rows = db.query("SELECT granted, terms_version, source FROM blok_privacy_consents WHERE subject = 'ana' ORDER BY at").all();
    expect(rows).toEqual([
      { granted: 1, terms_version: "2026-01", source: "privacy-center" },
      { granted: 0, terms_version: "2026-01", source: "privacy-center" },
    ]);

    // new terms: the decision made under the old ones shows as outdated
    db.run("UPDATE privacy_center_purposes SET terms_version = '2026-02' WHERE purpose = 'marketing.email'");
    expect(purpose((await page("ana")).body.props, "marketing.email")).toMatchObject({ state: "revoked", outdated: 1, termsVersion: "2026-02" });
    await post("ana", "/privacy/center/consents", { purpose: "marketing.email", granted: true });
    expect(purpose((await page("ana")).body.props, "marketing.email")).toMatchObject({ state: "granted", outdated: 0, decidedTerms: "2026-02" });
  });

  test("a purpose the app does not ask for goes back to the page with the error under the field", async () => {
    const sent = await post("ana", "/privacy/center/consents", { purpose: "selling.data", granted: true });
    expect(sent).toMatchObject({ status: 302, location: "/privacy" });
    expect((await page("ana", sent.flash)).body.props.errors).toEqual({ purpose: "This app does not ask consent for that purpose." });
    expect(count("SELECT COUNT(*) AS n FROM blok_privacy_consents WHERE purpose = 'selling.data'")).toBe(0);
  });

  test("an export is asked for, listed as ready and downloaded as JSON by its owner only", async () => {
    const sent = await post("ana", "/privacy/center/export");
    expect(sent).toMatchObject({ status: 302, location: "/privacy" });
    const visit = (await page("ana", sent.flash)).body;
    expect(visit.flash).toEqual({ success: "Your data export is ready: download it from the list below." });
    const [req] = visit.props.requests;
    expect(req).toMatchObject({ kind: "export", status: "ready" });
    expect(Date.parse(req.expiresAt) - Date.parse(req.createdAt)).toBe(7 * 86_400_000);

    const res = await fetch(`${app.url}/privacy/center/exports/${req.id}`, { headers: { cookie: cookie("ana") } });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toBe(`attachment; filename="my-data-${req.id}.json"`);
    const data = await res.json();
    expect(data.subject).toBe("ana");
    const table = (name: string) => data.tables.find((t: any) => t.table === name);
    expect(table("blok_auth_users").rows).toEqual([{ id: "ana", email: "ana@example.com", created_at: "2026-01-01T00:00:00Z" }]);
    expect(JSON.stringify(data)).not.toContain("password_hash");
    expect(table("blok_auth_codes").count).toBe(1); // matched by the account's e-mail
    expect(table("blok_privacy_consents").count).toBe(3);
    expect(table("privacy_center_requests").rows.map((r: any) => r.id)).toEqual([req.id]);
    expect(count("SELECT COUNT(*) AS n FROM blok_audit_events WHERE stream = 'privacy' AND action = 'privacy.exported' AND entity_id = ?", data.subjectHash)).toBe(1);

    // another user: the link is a 404, and the page lists none of ana's requests
    const theirs = await fetch(`${app.url}/privacy/center/exports/${req.id}`, { headers: { cookie: cookie("bia") } });
    expect(theirs.status).toBe(404);
    expect((await page("bia")).body.props.requests).toEqual([]);

    // an expired link is a 410
    db.run("UPDATE privacy_center_requests SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ?", [req.id]);
    expect((await fetch(`${app.url}/privacy/center/exports/${req.id}`, { headers: { cookie: cookie("ana") } })).status).toBe(410);
  });

  test("account deletion needs DELETE typed, waits the grace period, refuses a second one and can be cancelled", async () => {
    const wrong = await post("bia", "/privacy/center/erase", { confirm: "delete" });
    expect(wrong.location).toBe("/privacy");
    expect((await page("bia", wrong.flash)).body.props.errors).toEqual({ confirm: "Type DELETE to confirm." });

    const sent = await post("bia", "/privacy/center/erase", { confirm: "DELETE" });
    expect(sent).toMatchObject({ status: 302, location: "/privacy" });
    const visit = (await page("bia", sent.flash)).body;
    const [req] = visit.props.requests;
    expect(req).toMatchObject({ kind: "erase", status: "scheduled" });
    expect(Date.parse(req.dueAt) - Date.parse(req.createdAt)).toBe(7 * 86_400_000);
    expect(visit.flash.success).toBe(`Your account will be deleted on ${req.dueAt.slice(0, 10)}. You can cancel until then.`);
    expect(count("SELECT COUNT(*) AS n FROM blok_dispatch WHERE queue = 'privacy-center-erase'")).toBe(1);

    const again = await post("bia", "/privacy/center/erase", { confirm: "DELETE" });
    expect((await page("bia", again.flash)).body.props.errors).toEqual({ confirm: "Your account is already scheduled for deletion." });

    const cancelled = await post("bia", "/privacy/center/erase/cancel");
    expect((await page("bia", cancelled.flash)).body).toMatchObject({
      flash: { success: "The deletion of your account was cancelled." },
      props: { requests: [{ id: req.id, status: "cancelled" }] },
    });
    const twice = await post("bia", "/privacy/center/erase/cancel");
    expect((await page("bia", twice.flash)).body.props.errors).toEqual({ conflict: "There is no account deletion to cancel." });
    expect(count("SELECT COUNT(*) AS n FROM blok_auth_users WHERE id = 'bia'")).toBe(1);
  });

  test("when the grace period ends the queued job erases the account, audits it and marks the request done", async () => {
    db.run("UPDATE privacy_center_settings SET erase_grace_days = 0");
    await post("caio", "/privacy/center/consents", { purpose: "analytics", granted: true });
    const sent = await post("caio", "/privacy/center/erase", { confirm: "DELETE" });
    expect(sent.status).toBe(302);
    const id = (db.query("SELECT id FROM privacy_center_requests WHERE kind = 'erase' AND created_at = (SELECT MAX(created_at) FROM privacy_center_requests)").get() as { id: string }).id;

    const done = await eventually(() => db.query("SELECT subject, status, receipt_id FROM privacy_center_requests WHERE id = ? AND status = 'done'").get(id) as any, 15_000);
    expect(done.subject).toMatch(/^erased_[0-9a-f]+$/);
    expect(count("SELECT COUNT(*) AS n FROM blok_auth_users WHERE id = 'caio'")).toBe(0);
    expect(count("SELECT COUNT(*) AS n FROM blok_auth_codes WHERE email = 'caio@example.com'")).toBe(0);
    expect(count("SELECT COUNT(*) AS n FROM blok_privacy_consents WHERE subject = 'caio'")).toBe(0);
    expect(count("SELECT COUNT(*) AS n FROM privacy_center_requests WHERE subject = 'caio'")).toBe(0);

    const receipt = db.query("SELECT kind, subject_hash, requested_by, summary_json FROM blok_privacy_requests WHERE id = ?").get(done.receipt_id) as any;
    expect(receipt).toMatchObject({ kind: "erase", requested_by: "self" });
    expect(receipt.subject_hash).toBe(new Bun.CryptoHasher("sha256").update("caio").digest("hex"));
    const summary = JSON.parse(receipt.summary_json);
    expect(summary.tables.find((t: any) => t.table === "blok_auth_users")).toMatchObject({ action: "delete", rows: 1 });
    expect(summary.tables.find((t: any) => t.table === "privacy_center_requests")).toMatchObject({ action: "anonymize", rows: 1 });
    expect(JSON.stringify(receipt)).not.toContain("caio@example.com");
    expect(count("SELECT COUNT(*) AS n FROM blok_audit_events WHERE stream = 'privacy' AND action = 'privacy.erased' AND entity_id = ?", receipt.subject_hash)).toBe(1);

    // the others are untouched, and caio's page is empty now
    expect(count("SELECT COUNT(*) AS n FROM blok_auth_users WHERE id IN ('ana', 'bia')")).toBe(2);
    expect((await page("caio")).body.props.requests).toEqual([]);
  }, 30_000);

  test("a cancelled erasure whose job comes due erases nothing", async () => {
    db.run("UPDATE privacy_center_settings SET erase_grace_days = 7");
    await post("ana", "/privacy/center/erase", { confirm: "DELETE" });
    const { id } = (await page("ana")).body.props.requests.find((r: any) => r.kind === "erase");
    await post("ana", "/privacy/center/erase/cancel");
    // bring the queued job forward: it finds the request cancelled
    const job = `privacy-center-erase:${id}`;
    db.run("UPDATE blok_dispatch SET run_after_ms = 0 WHERE id = ?", [job]);
    await eventually(() => (db.query("SELECT status FROM blok_dispatch WHERE id = ?").get(job) as any)?.status === "completed", 15_000);
    expect(count("SELECT COUNT(*) AS n FROM blok_auth_users WHERE id = 'ana'")).toBe(1);
    expect((await page("ana")).body.props.requests.find((r: any) => r.kind === "erase").status).toBe("cancelled");
  }, 30_000);
});
