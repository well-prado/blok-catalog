// graphql/request@1 beyond its request.test.json case: what it sends and how each answer reads, against a local server.
import { afterAll, beforeEach, expect, test } from "bun:test";
import contract from "./request.contract.json";
import execute from "./request";

let answer: { status?: number; body: unknown };
let seen: { headers: Headers; body: any }[] = [];
const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  async fetch(req) {
    seen.push({ headers: req.headers, body: await req.json() });
    return typeof answer.body === "string" ? new Response(answer.body) : Response.json(answer.body, { status: answer.status ?? 200 });
  },
});
afterAll(() => server.stop(true));
beforeEach(() => {
  seen = [];
  answer = { body: { data: { me: { id: "1" } } } };
});
const ctx = (over = {}, conn = {}) => ({ stepStarts: 1, connections: { graphql: { url: `http://127.0.0.1:${server.port}/`, token: "fake-token", ...conn } }, ...over });
const failure = async (p: Promise<unknown>) => {
  const e: any = await p.then(() => null, (e) => e);
  expect(contract.errors).toContain(e?.code);
  expect(e.message).not.toContain("fake-token");
  return e;
};

test("sends the query and its variables with the token, and answers the data", async () => {
  expect(await execute({ query: "query($a: ID) { me { id } }", variables: { a: 1 } }, ctx())).toEqual({ status: "done", data: { me: { id: "1" } } });
  expect(seen[0]!.body).toEqual({ query: "query($a: ID) { me { id } }", variables: { a: 1 } });
  expect(seen[0]!.headers.get("authorization")).toBe("Bearer fake-token");
});

test("a limit after another field of the mutation ran is not rate_limited (nothingDone)", async () => {
  const limit = [{ message: "slow down", extensions: { code: "THROTTLED" } }];
  const run = async (data: any) => {
    answer = { status: 200, body: { errors: limit, data } };
    return (await failure(execute({ query: "mutation { a b }" }, ctx()))).code;
  };
  expect(await run({ a: null, b: null })).toBe("rate_limited");
  expect(await run({ a: { id: 1 }, b: null })).toBe("upstream_unavailable");
});

test("header: the token goes in a header of its own", async () => {
  await execute({ query: "{ me { id } }" }, ctx({}, { header: "x-api-key" }));
  expect(seen[0]!.headers.get("x-api-key")).toBe("fake-token");
  expect(seen[0]!.headers.get("authorization")).toBeNull();
});

test("a mutation in a step that started before sends nothing; a query runs again", async () => {
  const again = ctx({ stepStarts: 2 });
  expect(await execute({ query: "mutation { pay }" }, again)).toEqual({ status: "maybe_done" });
  expect(seen).toHaveLength(0);
  await execute({ query: '# not a mutation\n{ search(q: "mutation") { id } }' }, again);
  expect(seen).toHaveLength(1);
});

test.each([
  [200, { errors: [{ message: "no fake-token here", extensions: { code: "FORBIDDEN" } }], data: null }, "forbidden"],
  [200, { errors: [{ message: "slow down", extensions: { code: "THROTTLED" } }] }, "rate_limited"],
  [200, { errors: [{ message: "out of stock" }] }, "provider_rejected"],
  [400, { errors: [{ message: "Syntax Error" }] }, "invalid_input"],
  [401, {}, "unauthorized"],
  [503, {}, "upstream_unavailable"],
  [200, "<html>", "provider_rejected"],
])("HTTP %d %j: %s", async (status, body, code) => {
  answer = { status, body };
  expect((await failure(execute({ query: "{ me { id } }" }, ctx()))).code).toBe(code);
});
