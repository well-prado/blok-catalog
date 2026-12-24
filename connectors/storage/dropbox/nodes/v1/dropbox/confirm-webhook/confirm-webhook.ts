// dropbox/confirm-webhook@1: Answers the request Dropbox makes to a webhook's address before it uses it, with the
// challenge it sent.
import { type Ctx } from "../lib/client.ts";

type Input = { challenge: string };
type Output = {
  $http: { status: number; headers: { "content-type": string; "x-content-type-options": string }; rawText: string };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  return { $http: { status: 200, headers: { "content-type": "text/plain", "x-content-type-options": "nosniff" }, rawText: input.challenge } };
}
