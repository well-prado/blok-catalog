// facebook-pages/confirm-webhook@1: Answers the request Meta makes to a webhook's address before it uses it (GET
// with hub.mode, hub.verify_token and hub.challenge): checks the token and gives the challenge back, as plain
// text.
import { fail, type Ctx } from "../lib/client.ts";

type Input = { query: Record<string, unknown> };
type Output = {
  $http: { status: number; headers: { "content-type": string; "x-content-type-options": string }; rawText: string };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const token = ctx.connections?.["facebook-pages"]?.verifyToken;
  if (!token) throw new Error("the facebook-pages connection has no verifyToken field");
  const challenge = input.query["hub.challenge"];
  if (input.query["hub.mode"] !== "subscribe" || typeof challenge !== "string") throw fail("invalid_input", "this is not Meta's request to confirm a webhook");
  if (input.query["hub.verify_token"] !== token) throw fail("forbidden", "hub.verify_token is not the connection's verifyToken");
  return { $http: { status: 200, headers: { "content-type": "text/plain", "x-content-type-options": "nosniff" }, rawText: challenge } };
}
