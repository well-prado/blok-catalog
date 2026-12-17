// The recipe ejected into a real app and run under blokctl dev: every route, each user seeing only their notes.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { hasBlokctl, recipeApp, type RecipeApp } from "../../../kit/blok-app";

describe.skipIf(!hasBlokctl)("crud-api", () => {
  let app: RecipeApp;
  beforeAll(async () => void (app = await recipeApp("crud-api")), 60_000);
  afterAll(() => app?.stop());

  const call = async (method: string, path: string, user: string | null, body?: unknown) => {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (user) headers.authorization = `Bearer dev:${user}`;
    const res = await fetch(`${app.url}${path}`, { method, headers, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };

  test("a user writes, reads, lists and deletes their note", async () => {
    const put = await call("PUT", "/notes/n1", "ana", { title: "first", body: "hi" });
    expect(put).toMatchObject({ status: 200, body: { id: "n1", title: "first", body: "hi" } });
    expect((await call("PUT", "/notes/n1", "ana", { title: "first v2" })).body.title).toBe("first v2");
    expect(await call("GET", "/notes/n1", "ana")).toMatchObject({ status: 200, body: { id: "n1", title: "first v2" } });
    expect((await call("GET", "/notes", "ana")).body.notes.map((n: any) => n.id)).toEqual(["n1"]);
    expect(await call("DELETE", "/notes/n1", "ana")).toMatchObject({ status: 200, body: { deleted: "n1" } });
    expect((await call("GET", "/notes/n1", "ana")).status).toBe(404);
    expect((await call("DELETE", "/notes/n1", "ana")).status).toBe(404);
  });

  test("another user can neither see nor take a note", async () => {
    await call("PUT", "/notes/n2", "ana", { title: "ana's" });
    expect((await call("GET", "/notes/n2", "bia")).status).toBe(404);
    expect((await call("PUT", "/notes/n2", "bia", { title: "mine now" })).status).toBe(404);
    expect((await call("DELETE", "/notes/n2", "bia")).status).toBe(404);
    expect((await call("GET", "/notes", "bia")).body.notes).toEqual([]);
    expect((await call("GET", "/notes/n2", "ana")).body.title).toBe("ana's");
  });

  test("a note without a title is a 400 and no caller gets in unsigned", async () => {
    expect(await call("PUT", "/notes/n3", "ana", { body: "x" })).toMatchObject({ status: 400, body: { error: "sql_constraint_failed" } });
    expect((await call("GET", "/notes", null)).status).toBe(401);
  });
});
