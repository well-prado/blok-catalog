// evolution-api/get-qr-code@1: Starts an instance's connection and answers the QR code its phone reads, or a code
// to type.
import { call, type Ctx } from "../lib/client.ts";

type Input = { instance: string; number?: string };
type Output = { connected: boolean; qrDataUrl: string | null; qrText: string | null; pairingCode: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/instance/connect/${encodeURIComponent(input.instance)}`, { query: { number: input.number } });
  return { connected: data.instance?.state === "open", qrDataUrl: data.base64 ?? null, qrText: data.code ?? null, pairingCode: data.pairingCode ?? null };
}
