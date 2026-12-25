// The firebase connection with a service account's key file: the nodes trade it for an access token and keep that.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { createVerify, generateKeyPairSync } from "node:crypto";
import { startFakeHttp } from "../../../../kit/fake-http";
import { FAKE_PROJECT, FAKE_TOKEN, startFakeFirebase } from "../fake/server";
import contract from "../nodes/v1/firebase/fcm-send/fcm-send.contract.json";
import send from "../nodes/v1/firebase/fcm-send/fcm-send";
import get from "../nodes/v1/firebase/firestore-get/firestore-get";
import { ctxFor, failure } from "./helpers";

const keys = generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
const fake = startFakeFirebase();
let answers: Response[] = [];
let asked: string[] = [];
const google = startFakeHttp(async (req) => {
  asked.push(new URLSearchParams(req.body as string).get("assertion")!);
  return answers.shift() ?? Response.json({ access_token: FAKE_TOKEN, expires_in: 3599 });
});
afterAll(() => (fake.stop(), google.stop()));
let account = 0;
beforeEach(() => {
  fake.reset();
  [answers, asked] = [[], []];
  account++; // tokens are kept by account
});

const ctx = (over: Record<string, unknown> = {}) => {
  const file = { client_email: `push${account}@demo.iam`, private_key: keys.privateKey, project_id: FAKE_PROJECT, token_uri: `${google.url}/token` };
  const firebase = { serviceAccountJson: JSON.stringify(file), apiBase: fake.url, ...over };
  return ctxFor(fake.url)({ connections: { firebase } });
};
const push = { token: "device-1", title: "Hi", body: "There" };

test("signs in once for many calls of every node, as the account, for both APIs", async () => {
  await Promise.all([send(push, ctx()), send(push, ctx())]);
  expect(await get({ path: "users/ada" }, ctx())).toMatchObject({ path: "users/ada" });
  expect(asked).toHaveLength(1);
  const [h, c, s] = asked[0]!.split(".");
  expect(createVerify("RSA-SHA256").update(`${h}.${c}`).verify(keys.publicKey, s!, "base64url")).toBe(true);
  const claims = JSON.parse(Buffer.from(c!, "base64url").toString());
  expect(claims).toMatchObject({ iss: `push${account}@demo.iam`, aud: `${google.url}/token` });
  expect(claims.scope).toContain("firebase.messaging");
});

test("a token Google refuses is not used again", async () => {
  answers = [Response.json({ access_token: "revoked", expires_in: 3599 })];
  expect((await failure(send(push, ctx()), contract.errors, "revoked")).code).toBe("unauthorized");
  expect(await send(push, ctx())).toMatchObject({ sent: 1 });
  expect(asked).toHaveLength(2);
});

test("Google away for a moment is asked again; away twice, nothing was sent", async () => {
  const away = () => new Response("", { status: 503 });
  answers = [away()];
  expect(await send(push, ctx())).toMatchObject({ sent: 1 });
  account++;
  fake.reset();
  answers = [away(), away()];
  const e = await failure(send(push, ctx()), contract.errors);
  expect(e.code).toBe("upstream_unavailable");
  expect(e.message).toContain("nothing was sent");
  expect(fake.requests).toHaveLength(0);
});

test("a key file that is not one, or that Google refuses: unauthorized, with no secret in the message", async () => {
  for (const serviceAccountJson of ["{", "{}", JSON.stringify({ client_email: "a", private_key: "b", project_id: "c" })])
    expect((await failure(send(push, ctx({ serviceAccountJson })), contract.errors)).code).toBe("unauthorized");
  answers = [Response.json({ error: "invalid_grant" }, { status: 400 })];
  const e = await failure(send(push, ctx()), contract.errors, keys.privateKey.slice(40, 80));
  expect(e.code).toBe("unauthorized");
  expect(e.message).toContain("invalid_grant");
});
