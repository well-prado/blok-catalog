// whatsapp-cloud/send-template@1 against the fake Cloud API.
import { expect, test } from "bun:test";
import { API_VERSION, FAKE_PHONE_NUMBER_ID, TEMPLATE } from "../fake/server";
import contract from "../nodes/v1/whatsapp-cloud/send-template/send-template.contract.json";
import execute from "../nodes/v1/whatsapp-cloud/send-template/send-template";
import { failure, fitsContract, useFake } from "./helpers";

const { fake, ctx } = useFake();

const components = [{ type: "body", parameters: [{ type: "text", text: "Ana" }] }];

test("sends the template with its language and components, and answers the wamid", async () => {
  const out = await execute({ to: "15551234567", name: TEMPLATE.name, language: TEMPLATE.language, components }, ctx());
  expect(out).toEqual({ status: "sent", to: "15551234567", waId: "15551234567", messageId: "wamid.FAKE1" });
  fitsContract(out, contract);
  expect(fake.requests).toHaveLength(1);
  expect(fake.requests[0]).toMatchObject({
    method: "POST",
    path: `/${API_VERSION}/${FAKE_PHONE_NUMBER_ID}/messages`,
    body: {
      messaging_product: "whatsapp",
      to: "15551234567",
      type: "template",
      template: { name: TEMPLATE.name, language: { code: TEMPLATE.language }, components },
    },
  });
});

test("without components it sends none", async () => {
  await execute({ to: "15551234567", name: TEMPLATE.name, language: TEMPLATE.language }, ctx());
  expect(fake.requests[0]!.body.template).toEqual({ name: TEMPLATE.name, language: { code: TEMPLATE.language } });
});

test("a step that started before sends nothing and answers maybe_sent", async () => {
  const out = await execute({ to: "15551234567", name: TEMPLATE.name, language: TEMPLATE.language }, ctx({ stepStarts: 3 }));
  expect(out).toEqual({ status: "maybe_sent", to: "15551234567" });
  expect(fake.requests).toHaveLength(0);
});

test("a template not approved in that language: whatsapp_refused (Graph answers 404 #132001)", async () => {
  const e = await failure(execute({ to: "15551234567", name: TEMPLATE.name, language: "pt_BR" }, ctx()), contract);
  expect(e.code).toBe("whatsapp_refused");
  expect(e.message).toContain("#132001");
});
