import { afterAll, beforeEach, expect, test } from "bun:test";
import { startFakeHttp } from "./fake-http";

const fake = startFakeHttp(() => Response.json({ from: "handler" }));
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

test("records each request with its parsed body", async () => {
  await (await fetch(`${fake.url}/a/b?x=1`, { method: "POST", body: JSON.stringify({ hi: 1 }) })).text();
  expect(fake.requests).toHaveLength(1);
  expect(fake.requestsTo("/a/*", "POST")[0]).toMatchObject({ path: "/a/b", body: { hi: 1 } });
  expect(fake.requests[0]!.query.get("x")).toBe("1");
});

test("a scripted answer is used its number of times, then the handler answers", async () => {
  fake.script({ path: "/*/b", status: 429, body: { slow: true }, times: 2 });
  const statuses = [];
  for (let i = 0; i < 3; i++) {
    const r = await fetch(`${fake.url}/a/b`);
    await r.text(); // an unread body leaves the kept-alive socket mid-answer for the next test
    statuses.push(r.status);
  }
  expect(statuses).toEqual([429, 429, 200]);
});

test("a dropped connection loses the answer", async () => {
  fake.script({ path: "/a", drop: true });
  // POST: Bun's fetch resends a GET once when a reused socket drops, so a GET may reach the fake twice.
  const lost = await fetch(`${fake.url}/a`, { method: "POST" }).then((r) => r.text()).then(() => null, (e) => e.code);
  expect(lost).toBe("ECONNRESET");
  expect(fake.requestsTo("/a")).toHaveLength(1);
});
