// dropbox/confirm-webhook@1: Answers the request Dropbox makes to a webhook's address before it uses it, with the
// challenge it sent.
import { fail, type Ctx } from "../lib/client.ts";

type Input = { challenge: string };
type Output = {
  $http: { status: number; headers: { "content-type": string; "x-content-type-options": string }; rawText: string };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!/^[\w-]{1,200}$/.test(input.challenge)) throw fail("invalid_input", "this is not Dropbox's request to confirm a webhook");
  return { $http: { status: 200, headers: { "content-type": "text/plain", "x-content-type-options": "nosniff" }, rawText: input.challenge } };
}
