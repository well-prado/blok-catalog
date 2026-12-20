// whatsapp-cloud/send-text@1 against the fake Cloud API: one test per behaviour the contract promises.
import { expect, test } from "bun:test";
import { API_VERSION, FAKE_PHONE_NUMBER_ID, FAKE_TOKEN, UNKNOWN_RECIPIENT } from "../fake/server";
import contract from "../nodes/v1/whatsapp-cloud/send-text/send-text.contract.json";
import execute from "../nodes/v1/whatsapp-cloud/send-text/send-text";
import { failure, fitsContract, useFake } from "./helpers";

const { fake, ctx } = useFake();

test("sends the text once, with the token only in the Authorization header, and answers the wamid", async () => {
  const out = await execute({ to: "+55 11 99999-0000", body: "hi https://blok.dev", previewUrl: true }, ctx());
  expect(out).toEqual({ status: "sent", to: "+55 11 99999-0000", waId: "5511999990000", messageId: "wamid.FAKE1" });
  fitsContract(out, contract);
  expect(fake.requests).toHaveLength(1);
  const req = fake.requests[0]!;
  expect(req).toMatchObject({
    method: "POST",
    path: `/${API_VERSION}/${FAKE_PHONE_NUMBER_ID}/messages`,
    body: {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: "+55 11 99999-0000",
      type: "text",
      text: { body: "hi https://blok.dev", preview_url: true },
    },
  });
  expect(req.headers.get("authorization")).toBe(`Bearer ${FAKE_TOKEN}`);
  expect(req.path).not.toContain(FAKE_TOKEN);
});

test("previewUrl defaults to false", async () => {
  await execute({ to: "15551234567", body: "hi" }, ctx());
  expect(fake.requests[0]!.body.text).toEqual({ body: "hi", preview_url: false });
});

test("a step that started before sends nothing and answers maybe_sent", async () => {
  const out = await execute({ to: "15551234567", body: "hi" }, ctx({ stepStarts: 2, attempt: 2 }));
  expect(out).toEqual({ status: "maybe_sent", to: "15551234567" });
  fitsContract(out, contract);
  expect(fake.requests).toHaveLength(0);
});

test("outside a run (stepStarts null) it sends", async () => {
  expect(await execute({ to: "15551234567", body: "hi" }, ctx({ stepStarts: null, stepKey: null }))).toMatchObject({ status: "sent" });
});

test("a recipient outside the allowed list (#131030): provider_rejected, in Meta's words", async () => {
  const e = await failure(execute({ to: UNKNOWN_RECIPIENT, body: "hi" }, ctx()), contract);
  expect(e.code).toBe("provider_rejected");
  expect(e.message).toContain("(#131030) Recipient phone number not in allowed list");
  expect(e.message).toContain("Add recipient phone number to recipient list");
});

test("a blank body: invalid_input before any request", async () => {
  expect((await failure(execute({ to: "15551234567", body: " " }, ctx()), contract)).code).toBe("invalid_input");
  expect(fake.requests).toHaveLength(0);
});

test("no accessToken or phoneNumberId in the connection: a configuration error, nothing sent", async () => {
  for (const whatsapp of [{ phoneNumberId: FAKE_PHONE_NUMBER_ID }, { accessToken: FAKE_TOKEN }]) {
    const e: any = await execute({ to: "15551234567", body: "hi" }, ctx({ connections: { whatsapp } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined(); // not a business error: an unexpected 500
  }
  expect(fake.requests).toHaveLength(0);
});
