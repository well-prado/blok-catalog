// deepl/translate@1 against the fake DeepL API: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_KEY, startFakeDeepl } from "../fake/server";
import contract from "../nodes/v1/deepl/translate/translate.contract.json";
import execute, { apiBase } from "../nodes/v1/deepl/translate/translate";
import { failure, fits } from "./contract";

const fake = startFakeDeepl();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = (over: Record<string, unknown> = {}) => ({ deepl: { authKey: FAKE_KEY, apiBase: fake.url, ...over } });
const ctx = (connections: any = conn()) => ({ stepKey: "run_1:tr", attempt: 1, stepStarts: 1, connections });
const PATH = "/v2/translate";

test("one POST with the key in the DeepL-Auth-Key header and DeepL's field names; translations in order", async () => {
  const out = await execute(
    { text: ["Hello", "Good morning"], targetLang: "pt-br", formality: "less", tagHandling: "html", context: "A greeting card." },
    ctx(),
  );
  expect(out).toEqual({
    translations: [
      { text: "[PT-BR] Hello", detectedSourceLang: "EN" },
      { text: "[PT-BR] Good morning", detectedSourceLang: "EN" },
    ],
  });
  fits(out, contract.output);
  expect(fake.requests).toHaveLength(1);
  const r = fake.requests[0]!;
  expect([r.method, r.path]).toEqual(["POST", PATH]);
  expect(r.headers.get("authorization")).toBe(`DeepL-Auth-Key ${FAKE_KEY}`);
  expect(r.body).toEqual({ text: ["Hello", "Good morning"], target_lang: "PT-BR", formality: "less", tag_handling: "html", context: "A greeting card." });
});

test("sourceLang is sent upper-case", async () => {
  await execute({ text: ["Olá"], targetLang: "EN-US", sourceLang: "pt" }, ctx());
  expect(fake.requests[0]!.body).toEqual({ text: ["Olá"], target_lang: "EN-US", source_lang: "PT" });
});

test("a key ending in :fx calls the Free API, any other the Pro API; apiBase wins over both", () => {
  expect(apiBase("abc:fx")).toBe("https://api-free.deepl.com");
  expect(apiBase("abc")).toBe("https://api.deepl.com");
  expect(apiBase("abc:fx", "http://127.0.0.1:9/")).toBe("http://127.0.0.1:9");
});

test("refused before sending: no text, over 50 texts, a bad language code, over 128 KiB", async () => {
  const bad = [
    { text: [], targetLang: "DE" },
    { text: Array.from({ length: 51 }, () => "x"), targetLang: "DE" },
    { text: ["x"], targetLang: "german" },
    { text: ["x"], targetLang: "DE", sourceLang: "EN-US" },
    { text: ["x".repeat(130 * 1024)], targetLang: "DE" },
  ];
  for (const b of bad) expect((await failure(execute(b as any, ctx()), contract, FAKE_KEY)).code).toBe("invalid_input");
  expect(fake.requests).toHaveLength(0);
});

test("no authKey in the connection: a configuration error, nothing sent", async () => {
  const e: any = await execute({ text: ["x"], targetLang: "DE" }, ctx({ deepl: { apiBase: fake.url } })).catch((e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(e.code).toBeUndefined();
  expect(fake.requests).toHaveLength(0);
});

describe("errors", () => {
  const run = () => execute({ text: ["Hello"], targetLang: "DE" }, ctx());

  test("a wrong key (403): unauthorized, and the message does not carry it", async () => {
    const e = await failure(execute({ text: ["x"], targetLang: "DE" }, ctx(conn({ authKey: "wrong-deepl-key:fx" }))), contract, FAKE_KEY);
    expect(e.code).toBe("unauthorized");
    expect(e.message).not.toContain("wrong-deepl-key");
  });

  test("400: invalid_input in DeepL's words", async () => {
    const e = await failure(execute({ text: ["x"], targetLang: "XX" }, ctx()), contract, FAKE_KEY);
    expect(e).toMatchObject({ code: "invalid_input", message: "Value for 'target_lang' not supported." });
  });

  test("413: invalid_input", async () => {
    fake.script({ path: PATH, status: 413, body: { message: "Request Entity Too Large" } });
    expect((await failure(run(), contract, FAKE_KEY)).code).toBe("invalid_input");
  });

  test("456: quota_exceeded", async () => {
    fake.script({ path: PATH, status: 456, body: { message: "Quota exceeded" } });
    expect((await failure(run(), contract, FAKE_KEY)).code).toBe("quota_exceeded");
  });

  test("429 and 529: rate_limited, with Retry-After", async () => {
    fake.script({ path: PATH, status: 429, body: { message: "Too many requests" } }, { path: PATH, status: 529 });
    for (let i = 0; i < 2; i++) {
      const e = await failure(run(), contract, FAKE_KEY);
      expect(e.code).toBe("rate_limited");
      expect(e.message).toContain("retry after");
    }
  });

  test("a 5xx: upstream_unavailable", async () => {
    fake.script({ path: PATH, status: 503, body: { message: "Service unavailable" } });
    expect((await failure(run(), contract, FAKE_KEY)).code).toBe("upstream_unavailable");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: PATH, drop: true });
    expect((await failure(run(), contract, FAKE_KEY)).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    expect((await failure(execute({ text: ["x"], targetLang: "DE" }, ctx(conn({ apiBase: "http://127.0.0.1:1" }))), contract, FAKE_KEY)).code).toBe("upstream_unavailable");
  });
});
