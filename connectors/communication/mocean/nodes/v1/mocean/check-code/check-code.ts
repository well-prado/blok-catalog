// mocean/check-code@1: Checks the code a person typed. A check counts as one of three tries, so it is an effect.
import { call, type Ctx, checked } from "../lib/client.ts";

type Input = { requestId: string; code: string };
type Output = { valid: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/verify/check", { form: { "mocean-reqid": input.requestId, "mocean-code": input.code, "mocean-resp-format": "json" }, write: true });
  if (Number(data.status) === 16) return { valid: false };
  checked(data, "verify");
  return { valid: true };
}
