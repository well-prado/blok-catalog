// waha/get-qr-code@1: Answers the QR code a session's phone reads; conflict when the session does not wait for
// one.
import { call, type Ctx } from "../lib/client.ts";

type Input = { session?: string };
type Output = { qrText: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/api/${encodeURIComponent(input.session ?? "default")}/auth/qr`, { query: { format: "raw" } });
  return { qrText: data.value };
}
