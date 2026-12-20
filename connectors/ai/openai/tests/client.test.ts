// The shared lib's timeout path, which every openai node's `timeout` error comes from: an API that does not answer in
// time (the nodes wait minutes; here the lib is called with a short wait).
import { afterAll, expect, test } from "bun:test";
import { post, postForBytes, postForm } from "../nodes/v1/openai/lib/client.ts";

const slow = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => Bun.sleep(2_000).then(() => Response.json({})) });
afterAll(() => slow.stop(true));
const ctx = { connections: { openai: { apiKey: "fake-openai-key", apiBase: `http://127.0.0.1:${slow.port}/v1` } } };

async function timedOut(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toMatchObject({ code: "timeout", retryable: false });
  expect(e.message).toContain("did not answer in");
}

test("JSON in, JSON out (chat, embed, generate-image, moderate): timeout", () => timedOut(post(ctx, "/moderations", { input: "x" }, 100)));
test("multipart in (transcribe): timeout", () => timedOut(postForm(ctx, "/audio/transcriptions", new FormData(), 100)));
test("audio out (speak): timeout", () => timedOut(postForBytes(ctx, "/audio/speech", { input: "x" }, 100, 1024, "too big")));
