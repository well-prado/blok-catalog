// The whatsapp-cloud nodes against the fake WhatsApp: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/media";
import sendMedia from "../nodes/v1/whatsapp-cloud/send-media/send-media";
import sendMediaContract from "../nodes/v1/whatsapp-cloud/send-media/send-media.contract.json";
import sendInteractive from "../nodes/v1/whatsapp-cloud/send-interactive/send-interactive";
import sendInteractiveContract from "../nodes/v1/whatsapp-cloud/send-interactive/send-interactive.contract.json";
import sendReaction from "../nodes/v1/whatsapp-cloud/send-reaction/send-reaction";
import sendReactionContract from "../nodes/v1/whatsapp-cloud/send-reaction/send-reaction.contract.json";
import sendLocation from "../nodes/v1/whatsapp-cloud/send-location/send-location";
import sendLocationContract from "../nodes/v1/whatsapp-cloud/send-location/send-location.contract.json";
import uploadMedia from "../nodes/v1/whatsapp-cloud/upload-media/upload-media";
import uploadMediaContract from "../nodes/v1/whatsapp-cloud/upload-media/upload-media.contract.json";
import getMedia from "../nodes/v1/whatsapp-cloud/get-media/get-media";
import getMediaContract from "../nodes/v1/whatsapp-cloud/get-media/get-media.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-whatsapp-cloud-accesstoken", phoneNumberId: "fake-whatsapp-cloud-phonenumberid" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { whatsapp: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("whatsapp-cloud/send-media@1", () => {
  const input = { to: "5511999990000", type: "document", url: "https://example.com/a.pdf", filename: "a.pdf", caption: "The bill" };

  test("POST /fake-whatsapp-cloud-phonenumberid/messages: what it sends and what it answers", async () => {
    const out = await sendMedia(input as any, ctx());
    expect(out).toEqual({ status: "sent", messageId: "wamid.1" } as any);
    fits(out, sendMediaContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/fake-whatsapp-cloud-phonenumberid/messages");
    expect(req.body).toEqual({ messaging_product: "whatsapp", recipient_type: "individual", to: "5511999990000", type: "document", document: { link: "https://example.com/a.pdf", caption: "The bill", filename: "a.pdf" } });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendMedia(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendMediaContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("whatsapp-cloud/send-interactive@1", () => {
  const input = { to: "5511999990000", body: "Confirm?", buttons: [ { id: "yes", title: "Yes" } ], footer: "Shop" };

  test("POST /fake-whatsapp-cloud-phonenumberid/messages: what it sends and what it answers", async () => {
    const out = await sendInteractive(input as any, ctx());
    expect(out).toEqual({ status: "sent", messageId: "wamid.1" } as any);
    fits(out, sendInteractiveContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/fake-whatsapp-cloud-phonenumberid/messages");
    expect(req.body).toEqual({ messaging_product: "whatsapp", recipient_type: "individual", to: "5511999990000", type: "interactive", interactive: { type: "button", body: { text: "Confirm?" }, footer: { text: "Shop" }, action: { buttons: [ { type: "reply", reply: { id: "yes", title: "Yes" } } ] } } });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendInteractive(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendInteractiveContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("a list", async () => {
    const list = { button: "Choose", sections: [{ rows: [{ id: "1", title: "Mug" }] }] };
    await sendInteractive({ to: "5511999990000", body: "What?", list }, ctx());
    expect(fake.requests[0]!.body.interactive).toEqual({ type: "list", body: { text: "What?" }, action: list });
  });
});

describe("whatsapp-cloud/send-reaction@1", () => {
  const input = { to: "5511999990000", messageId: "wamid.0", emoji: "👍" };

  test("POST /fake-whatsapp-cloud-phonenumberid/messages: what it sends and what it answers", async () => {
    const out = await sendReaction(input as any, ctx());
    expect(out).toEqual({ messageId: "wamid.1" } as any);
    fits(out, sendReactionContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/fake-whatsapp-cloud-phonenumberid/messages");
    expect(req.body).toEqual({ messaging_product: "whatsapp", recipient_type: "individual", to: "5511999990000", type: "reaction", reaction: { message_id: "wamid.0", emoji: "👍" } });
  });
});

describe("whatsapp-cloud/send-location@1", () => {
  const input = { to: "5511999990000", latitude: -23.55, longitude: -46.63, name: "Shop" };

  test("POST /fake-whatsapp-cloud-phonenumberid/messages: what it sends and what it answers", async () => {
    const out = await sendLocation(input as any, ctx());
    expect(out).toEqual({ status: "sent", messageId: "wamid.1" } as any);
    fits(out, sendLocationContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/fake-whatsapp-cloud-phonenumberid/messages");
    expect(req.body).toEqual({ messaging_product: "whatsapp", recipient_type: "individual", to: "5511999990000", type: "location", location: { latitude: -23.55, longitude: -46.63, name: "Shop" } });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendLocation(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendLocationContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("whatsapp-cloud/upload-media@1", () => {
  const input = { contentBase64: "aGk=", mimeType: "text/plain", filename: "a.txt" };

  test("POST /fake-whatsapp-cloud-phonenumberid/media: what it sends and what it answers", async () => {
    const out = await uploadMedia(input as any, ctx());
    expect(out).toEqual({ mediaId: "m1" } as any);
    fits(out, uploadMediaContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/fake-whatsapp-cloud-phonenumberid/media");
  });

  test("a multipart upload with the file's type", async () => {
    await uploadMedia(input, ctx());
    expect(String(fake.requests[0]!.body)).toContain('filename="a.txt"');
    expect(String(fake.requests[0]!.body)).toContain("text/plain");
  });
});

describe("whatsapp-cloud/get-media@1", () => {
  const input = { mediaId: "m1" };

  test("GET /file/m1: what it sends and what it answers", async () => {
    const out = await getMedia(input as any, ctx());
    expect(out).toEqual({ contentBase64: "aGk=", mimeType: "text/plain", size: 2 } as any);
    fits(out, getMediaContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/file/m1");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [sendMedia, { to: "5511999990000", type: "document", url: "https://example.com/a.pdf", filename: "a.pdf", caption: "The bill" }, sendMediaContract, "/fake-whatsapp-cloud-phonenumberid/messages"],
  [sendInteractive, { to: "5511999990000", body: "Confirm?", buttons: [ { id: "yes", title: "Yes" } ], footer: "Shop" }, sendInteractiveContract, "/fake-whatsapp-cloud-phonenumberid/messages"],
  [sendReaction, { to: "5511999990000", messageId: "wamid.0", emoji: "👍" }, sendReactionContract, "/fake-whatsapp-cloud-phonenumberid/messages"],
  [sendLocation, { to: "5511999990000", latitude: -23.55, longitude: -46.63, name: "Shop" }, sendLocationContract, "/fake-whatsapp-cloud-phonenumberid/messages"],
  [uploadMedia, { contentBase64: "aGk=", mimeType: "text/plain", filename: "a.txt" }, uploadMediaContract, "/fake-whatsapp-cloud-phonenumberid/media"],
  [getMedia, { mediaId: "m1" }, getMediaContract, "/m1"],
];

describe.each(NODES)("failures of %p", (run, input, contract, path) => {
  test.each([
    [400, "invalid_input"],
    [401, "unauthorized"],
    [403, "forbidden"],
    [404, "not_found"],
    [409, "conflict"],
    [429, "rate_limited"],
    [503, "upstream_unavailable"],
  ])("HTTP %d: %s, in the service's words", async (status, code) => {
    fake.script({ path, status, body: refusal(status, "the reason given"), times: 2 });
    const e = await failure(run(input, ctx()), contract, conn);
    expect(e.code).toBe(code);
    expect(e.message).toContain("the reason given");
  });

  test("a 429 that names a wait: BLOK gets it as retryAfterMs", async () => {
    fake.script({ path, status: 429, headers: { "retry-after": "30" }, body: refusal(429, "slow down") });
    expect(await failure(run(input, ctx()), contract, conn)).toMatchObject({ code: "rate_limited", retryAfterMs: 30_000 });
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path, drop: true, times: 3 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("upstream_unavailable");
  });

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { whatsapp: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
