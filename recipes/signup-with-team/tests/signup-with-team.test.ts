// The recipe ejected into a real app with @blok/auth and @blok/teams, run under blokctl dev.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { hasBlokctl, recipeApp, type RecipeApp } from "../../../kit/blok-app";

describe.skipIf(!hasBlokctl)("signup-with-team", () => {
  let app: RecipeApp;
  beforeAll(async () => void (app = await recipeApp("signup-with-team")), 60_000);
  afterAll(() => app?.stop());

  const post = async (path: string, body: unknown) => {
    const res = await fetch(`${app.url}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  const myTeams = async (token: string) =>
    (await fetch(`${app.url}/me/teams`, { headers: { authorization: `Bearer ${token}` } }).then((r) => r.json())).teams;

  test("a sign-up creates the user and their team, and the session lists it as owner", async () => {
    const signup = await post("/signup", { email: "ana@example.com", password: "correct horse", team: "Acme" });
    expect(signup.status).toBe(201);
    expect(signup.body.team.name).toBe("Acme");
    expect(await myTeams(signup.body.token)).toEqual([{ id: signup.body.team.id, name: "Acme", slug: expect.any(String), role: "owner" }]);
    const login = await post("/auth/login", { email: "ana@example.com", password: "correct horse" });
    expect(login.status).toBe(200);
    expect(login.body.userId).toBe(signup.body.userId);
  });

  test("an email that already signed up is a 409 and gets no second team", async () => {
    const again = await post("/signup", { email: "ana@example.com", password: "correct horse", team: "Acme 2" });
    expect(again.status).toBe(409);
    const login = await post("/auth/login", { email: "ana@example.com", password: "correct horse" });
    expect((await myTeams(login.body.token)).map((t: any) => t.name)).toEqual(["Acme"]);
  });

  test("a team that cannot be created keeps no user either", async () => {
    const blank = await post("/signup", { email: "caio@example.com", password: "pw-caio-123", team: "   " });
    expect(blank.status).toBe(400);
    expect((await post("/auth/login", { email: "caio@example.com", password: "pw-caio-123" })).status).toBe(401);
  });
});
