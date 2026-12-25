// mailgun/send-email@1 against the fake Mailgun: one test per behaviour the contract promises.
import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_DOMAIN, FAKE_KEY, formOf, startFakeMailgun } from "../fake/server";
import contract from "../nodes/v1/mailgun/send-email/send-email.contract.json";
import execute from "../nodes/v1/mailgun/send-email/send-email";

const fake = startFakeMailgun();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = (over: Record<string, unknown> = {}) => ({ mailgun: { apiKey: FAKE_KEY, domain: FAKE_DOMAIN, apiBase: fake.url, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:send", attempt: 1, stepStarts: 1, connections: conn(), ...over });
const mail = { to: ["ana@example.com"], from: "App <hello@example.com>", subject: "Hi", text: "Hello" };

async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_KEY);
  return e as Error & { code: string };
}

test("sends once as a multipart form with basic auth api:<key>, and answers the id without brackets", async () => {
  const out = await execute(
    {
      ...mail,
      to: ["ana@example.com", "Bob <bob@example.com>"],
      html: "<p>Hello</p>",
      replyTo: "help@example.com",
      cc: ["c@example.com"],
      bcc: ["b@example.com"],
      attachments: [{ filename: "a.txt", contentBase64: Buffer.from("hello file").toString("base64"), contentType: "text/plain" }],
      tags: { flow: "welcome" },
    },
    ctx(),
  );
  expect(out).toEqual({ status: "sent", id: `20261220100000.0001@${FAKE_DOMAIN}`, provider: "mailgun" });
  expect(fake.requests).toHaveLength(1);
  const r = fake.requests[0]!;
  expect(r.path).toBe(`/v3/${FAKE_DOMAIN}/messages`);
  expect(r.headers.get("authorization")).toBe(`Basic ${Buffer.from(`api:${FAKE_KEY}`).toString("base64")}`);
  expect(r.headers.get("content-type")).toStartWith("multipart/form-data");
  const f = await formOf(r);
  expect(f.get("from")).toBe("App <hello@example.com>");
  expect(f.getAll("to")).toEqual(["ana@example.com", "Bob <bob@example.com>"]);
  expect(f.getAll("cc")).toEqual(["c@example.com"]);
  expect(f.getAll("bcc")).toEqual(["b@example.com"]);
  expect(f.get("subject")).toBe("Hi");
  expect(f.get("text")).toBe("Hello");
  expect(f.get("html")).toBe("<p>Hello</p>");
  expect(f.get("h:Reply-To")).toBe("help@example.com");
  expect(f.get("v:flow")).toBe("welcome");
  const file = f.get("attachment") as File;
  expect(file.name).toBe("a.txt");
  expect(file.type).toStartWith("text/plain");
  expect(await file.text()).toBe("hello file");
});

describe("region", () => {
  const realFetch = globalThis.fetch;
  let urls: string[] = [];
  beforeEach(() => {
    urls = [];
    globalThis.fetch = (async (url: string) => {
      urls.push(String(url));
      return Response.json({ id: "<x@mg>", message: "Queued. Thank you." });
    }) as any;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });
  const noBase = (region?: string) => ({ mailgun: { apiKey: FAKE_KEY, domain: FAKE_DOMAIN, ...(region ? { region } : {}) } });

  test("us (the default) is api.mailgun.net", async () => {
    await execute(mail, ctx({ connections: noBase() }));
    expect(urls).toEqual([`https://api.mailgun.net/v3/${FAKE_DOMAIN}/messages`]);
  });

  test("eu is api.eu.mailgun.net", async () => {
    await execute(mail, ctx({ connections: noBase("EU") }));
    expect(urls).toEqual([`https://api.eu.mailgun.net/v3/${FAKE_DOMAIN}/messages`]);
  });

  test("another region: invalid_input, nothing sent", async () => {
    expect((await failure(execute(mail, ctx({ connections: noBase("asia") })))).code).toBe("invalid_input");
    expect(urls).toEqual([]);
  });
});

test("a step that started before sends nothing and answers maybe_sent", async () => {
  expect(await execute(mail, ctx({ stepStarts: 2, attempt: 2 }))).toEqual({ status: "maybe_sent", id: "", provider: "mailgun" });
  expect(fake.requests).toHaveLength(0);
});

test("outside a run (stepStarts null) it sends", async () => {
  expect((await execute(mail, ctx({ stepStarts: null, stepKey: null }))).status).toBe("sent");
});

describe("errors", () => {
  test("no key or domain in the connection: unauthorized, nothing sent", async () => {
    expect((await failure(execute(mail, ctx({ connections: { mailgun: { domain: FAKE_DOMAIN } } })))).code).toBe("unauthorized");
    expect((await failure(execute(mail, ctx({ connections: { mailgun: { apiKey: FAKE_KEY } } })))).code).toBe("unauthorized");
    expect(fake.requests).toHaveLength(0);
  });

  test("a wrong key: unauthorized, and the message does not carry it", async () => {
    const e = await failure(execute(mail, ctx({ connections: conn({ apiKey: "wrong-key" }) })));
    expect(e).toMatchObject({ code: "unauthorized", message: "HTTP 401: Forbidden" });
    expect(e.message).not.toContain("wrong-key");
  });

  test("an unknown domain: not_found, in Mailgun's words", async () => {
    expect(await failure(execute(mail, ctx({ connections: conn({ domain: "other.example.com" }) })))).toMatchObject({
      code: "not_found",
      message: "Domain not found: other.example.com",
    });
  });

  test("a 400: invalid_input", async () => {
    fake.script({ path: "/v3/*/messages", status: 400, body: { message: "to parameter is not a valid address. please check documentation" } });
    expect((await failure(execute(mail, ctx()))).code).toBe("invalid_input");
  });

  test("a sandbox domain sending to an unauthorized recipient (403): forbidden", async () => {
    fake.script({ path: "/v3/*/messages", status: 403, body: { message: "Domain sandbox.mailgun.org is not allowed to send: Free accounts are for test purposes only." } });
    expect((await failure(execute(mail, ctx()))).code).toBe("forbidden");
  });

  test("402 Payment Required: quota_exceeded", async () => {
    fake.script({ path: "/v3/*/messages", status: 402, body: { message: "Account sending limit exceeded" } });
    expect((await failure(execute(mail, ctx()))).code).toBe("quota_exceeded");
  });

  test("429: rate_limited (retryable)", async () => {
    fake.script({ path: "/v3/*/messages", status: 429, body: { message: "Too many requests" } });
    expect((await failure(execute(mail, ctx()))).code).toBe("rate_limited");
    expect(contract.retryable).toContain("rate_limited");
  });

  test("a 5xx or a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/v3/*/messages", status: 503 }, { path: "/v3/*/messages", drop: true });
    expect((await failure(execute(mail, ctx()))).code).toBe("upstream_unavailable");
    expect((await failure(execute(mail, ctx()))).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    expect((await failure(execute(mail, ctx({ connections: conn({ apiBase: "http://127.0.0.1:9" }) })))).code).toBe("upstream_unavailable");
  });

  test("a storageKey attachment: invalid_input, nothing sent", async () => {
    expect((await failure(execute({ ...mail, attachments: [{ filename: "a.pdf", storageKey: "docs/a.pdf" }] }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });
});

test("no answer in time: timeout (not retryable: the e-mail may have gone out)", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    throw new DOMException("The operation timed out.", "TimeoutError");
  }) as any;
  try {
    const e = await failure(execute(mail, ctx()));
    expect(e.code).toBe("timeout");
    expect(e.message).toContain("may have been sent");
    expect(contract.retryable).not.toContain("timeout");
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("headers of its own, a file and an image inside the html", async () => {
  await execute({ ...mail, headers: { "X-Order": "7" }, attachments: [{ filename: "a.txt", contentBase64: "aGk=", contentType: "text/plain" }, { filename: "logo.png", contentBase64: "iVBORw==", contentType: "image/png", contentId: "logo" }] }, ctx());
  const form = await formOf(fake.requests[0]!);
  expect(form.get("h:X-Order")).toBe("7");
  expect((form.get("attachment") as File).name).toBe("a.txt");
  // <img src="cid:logo"> finds the file named logo.
  expect((form.get("inline") as File).name).toBe("logo");
});
