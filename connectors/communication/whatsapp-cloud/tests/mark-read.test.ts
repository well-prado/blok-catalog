// whatsapp-cloud/mark-read@1 against the fake Cloud API.
import { expect, test } from "bun:test";
import { API_VERSION, FAKE_PHONE_NUMBER_ID } from "../fake/server";
import contract from "../nodes/v1/whatsapp-cloud/mark-read/mark-read.contract.json";
import execute from "../nodes/v1/whatsapp-cloud/mark-read/mark-read";
import { failure, fitsContract, useFake } from "./helpers";

const { fake, ctx } = useFake();

test("marks the message read", async () => {
  const out = await execute({ messageId: "wamid.IN1" }, ctx());
  expect(out).toEqual({ status: "read", messageId: "wamid.IN1" });
  fitsContract(out, contract);
  expect(fake.requests[0]).toMatchObject({
    method: "POST",
    path: `/${API_VERSION}/${FAKE_PHONE_NUMBER_ID}/messages`,
    body: { messaging_product: "whatsapp", status: "read", message_id: "wamid.IN1" },
  });
});

test("a step that started before marks it again: a second read receipt changes nothing", async () => {
  expect(await execute({ messageId: "wamid.IN1" }, ctx({ stepStarts: 2 }))).toEqual({ status: "read", messageId: "wamid.IN1" });
  expect(fake.requests).toHaveLength(1);
});

test("an id that is not a message (#100): invalid_input", async () => {
  const e = await failure(execute({ messageId: "nope" }, ctx()), contract);
  expect(e).toMatchObject({ code: "invalid_input", message: "(#100) Invalid parameter" });
});
