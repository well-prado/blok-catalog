// posthog/capture@1 and posthog/identify@1 against the fake capture endpoint.
import { describe, expect, test } from "bun:test";
import { FAKE_KEY } from "../fake/server";
import captureContract from "../nodes/v1/posthog/capture/capture.contract.json";
import capture from "../nodes/v1/posthog/capture/capture";
import identifyContract from "../nodes/v1/posthog/identify/identify.contract.json";
import identify from "../nodes/v1/posthog/identify/identify";
import { UUID, ctx as stepCtx, failure, fitsContract, useFake } from "./helpers";

const fake = useFake();
const ctx = (over: Record<string, unknown> = {}) => stepCtx(fake, over);

describe("posthog/capture@1", () => {
  test("records the event with the project key, distinct id, properties, groups and timestamp", async () => {
    const out = await capture(
      { event: "order_paid", distinctId: "u_1", properties: { amount: 42 }, groups: { company: "acme" }, timestamp: "2026-12-20T10:00:00Z" },
      ctx(),
    );
    expect(out).toEqual({ accepted: true, uuid: expect.stringMatching(UUID) });
    fitsContract(captureContract, out);
    expect(fake.requests).toHaveLength(1);
    expect(fake.requests[0]).toMatchObject({
      method: "POST",
      path: "/i/v0/e/",
      body: {
        api_key: FAKE_KEY,
        event: "order_paid",
        distinct_id: "u_1",
        uuid: out.uuid,
        timestamp: "2026-12-20T10:00:00Z",
        properties: { amount: 42, $groups: { company: "acme" }, $lib: "blok-catalog" },
      },
    });
    expect(fake.requests[0]!.headers.get("content-type")).toBe("application/json");
  });

  test("the uuid comes from the stepKey (a v5 UUID): a retry sends the same one and PostHog keeps one event", async () => {
    const first = await capture({ event: "e", distinctId: "u_1" }, ctx());
    const again = await capture({ event: "e", distinctId: "u_1" }, ctx({ attempt: 2, stepStarts: 2 }));
    expect(first.uuid[14]).toBe("5");
    expect(again.uuid).toBe(first.uuid);
    expect(fake.events.size).toBe(1);
    expect((await capture({ event: "e", distinctId: "u_1" }, ctx({ stepKey: "run_2:track" }))).uuid).not.toBe(first.uuid);
  });

  test("outside a run (no stepKey) every call gets a new uuid", async () => {
    const a = await capture({ event: "e", distinctId: "u_1" }, ctx({ stepKey: null }));
    const b = await capture({ event: "e", distinctId: "u_1" }, ctx({ stepKey: null }));
    expect(a.uuid).not.toBe(b.uuid);
  });

  test("host is the PostHog instance when there is no apiBase", async () => {
    const conn = { posthog: { apiKey: FAKE_KEY, host: `${fake.url}/` } };
    expect(await capture({ event: "e", distinctId: "u_1" }, ctx({ connections: conn }))).toMatchObject({ accepted: true });
    expect(fake.requests[0]!.path).toBe("/i/v0/e/");
  });

  describe("errors", () => {
    test("a wrong key: unauthorized, in PostHog's words", async () => {
      const wrong = { posthog: { apiKey: "phc_wrong", apiBase: fake.url } };
      const e = await failure(captureContract, capture({ event: "e", distinctId: "u_1" }, ctx({ connections: wrong })));
      expect(e.code).toBe("unauthorized");
      expect(e.message).toStartWith("PostHog: Project API key invalid");
    });

    test("no apiKey: unauthorized, nothing sent", async () => {
      expect((await failure(captureContract, capture({ event: "e", distinctId: "u_1" }, ctx({ connections: { posthog: {} } })))).code).toBe("unauthorized");
      expect(fake.requests).toHaveLength(0);
    });

    test("an empty event or distinctId, or a bad timestamp: invalid_input, nothing sent", async () => {
      for (const input of [{ event: "", distinctId: "u_1" }, { event: "e", distinctId: "" }, { event: "e", distinctId: "u", timestamp: "soon" }])
        expect((await failure(captureContract, capture(input, ctx()))).code).toBe("invalid_input");
      expect(fake.requests).toHaveLength(0);
    });

    test("400: invalid_input", async () => {
      fake.script({ path: "/i/v0/e/", status: 400, body: { type: "validation_error", detail: "Invalid payload" } });
      expect(await failure(captureContract, capture({ event: "e", distinctId: "u_1" }, ctx()))).toMatchObject({ code: "invalid_input", message: "PostHog: Invalid payload" });
    });

    test("403: forbidden", async () => {
      fake.script({ path: "/i/v0/e/", status: 403, body: { detail: "Project is disabled" } });
      expect((await failure(captureContract, capture({ event: "e", distinctId: "u_1" }, ctx()))).code).toBe("forbidden");
    });

    test("429: rate_limited", async () => {
      fake.script({ path: "/i/v0/e/", status: 429 });
      expect((await failure(captureContract, capture({ event: "e", distinctId: "u_1" }, ctx()))).code).toBe("rate_limited");
    });

    test("a 5xx: upstream_unavailable", async () => {
      fake.script({ path: "/i/v0/e/", status: 503 });
      expect((await failure(captureContract, capture({ event: "e", distinctId: "u_1" }, ctx()))).code).toBe("upstream_unavailable");
    });

    test("a dropped connection: upstream_unavailable (the uuid makes a resend one event)", async () => {
      fake.script({ path: "/i/v0/e/", drop: true });
      expect((await failure(captureContract, capture({ event: "e", distinctId: "u_1" }, ctx()))).code).toBe("upstream_unavailable");
    });

    test("timeout is retryable: the uuid makes a resend one event", () => {
      expect(captureContract.retryable.sort()).toEqual(["rate_limited", "timeout", "upstream_unavailable"]);
    });
  });
});

describe("posthog/identify@1", () => {
  test("an $identify event with $set, $set_once and $anon_distinct_id", async () => {
    const out = await identify(
      { distinctId: "u_1", set: { plan: "pro" }, setOnce: { firstSeen: "2026-12-01" }, anonymousId: "anon_9" },
      ctx({ stepKey: "run_1:identify" }),
    );
    expect(out).toEqual({ accepted: true, uuid: expect.stringMatching(UUID) });
    fitsContract(identifyContract, out);
    expect(fake.requests[0]).toMatchObject({
      path: "/i/v0/e/",
      body: {
        event: "$identify",
        distinct_id: "u_1",
        uuid: out.uuid,
        properties: { $set: { plan: "pro" }, $set_once: { firstSeen: "2026-12-01" }, $anon_distinct_id: "anon_9" },
      },
    });
  });

  test("only what is given is sent", async () => {
    await identify({ distinctId: "u_1" }, ctx());
    expect(fake.requests[0]!.body.properties).toEqual({ $lib: "blok-catalog" });
  });

  test("a retry sends the same uuid", async () => {
    const a = await identify({ distinctId: "u_1", set: { plan: "pro" } }, ctx());
    const b = await identify({ distinctId: "u_1", set: { plan: "pro" } }, ctx({ attempt: 2 }));
    expect(b.uuid).toBe(a.uuid);
    expect(fake.events.size).toBe(1);
  });

  test("an anonymousId equal to distinctId: invalid_input, nothing sent", async () => {
    expect((await failure(identifyContract, identify({ distinctId: "u_1", anonymousId: "u_1" }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("a wrong key: unauthorized", async () => {
    const wrong = { posthog: { apiKey: "phc_wrong", apiBase: fake.url } };
    expect((await failure(identifyContract, identify({ distinctId: "u_1" }, ctx({ connections: wrong })))).code).toBe("unauthorized");
  });

  test("429: rate_limited; a 5xx: upstream_unavailable", async () => {
    fake.script({ path: "/i/v0/e/", status: 429 }, { path: "/i/v0/e/", status: 500 });
    expect((await failure(identifyContract, identify({ distinctId: "u_1" }, ctx()))).code).toBe("rate_limited");
    expect((await failure(identifyContract, identify({ distinctId: "u_1" }, ctx()))).code).toBe("upstream_unavailable");
  });
});
