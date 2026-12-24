// discord/verify-interaction@1: Checks that a slash command, button or form comes from Discord (Ed25519 signature
// over the raw body, 5 minutes at most) and answers it, parsed.
import { fail, type Ctx } from "../lib/client.ts";
import { createPublicKey, verify } from "node:crypto";

type Input = { signature: string; timestamp: string; body: string };
type Output = {
  type: "ping" | "command" | "component" | "autocomplete" | "modal" | "other";
  isPing: boolean;
  interaction: unknown;
};

const TYPE = ["other", "ping", "command", "component", "autocomplete", "modal"] as const;

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const publicKey = ctx.connections?.discord?.publicKey;
  if (!/^[0-9a-f]{64}$/i.test(publicKey ?? "")) throw new Error("the discord connection has no valid publicKey field");
  const key = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: Buffer.from(publicKey!, "hex").toString("base64url") }, format: "jwk" });
  const signature = Buffer.from(input.signature, "hex");
  if (signature.length !== 64 || !verify(null, Buffer.from(input.timestamp + input.body), key, signature))
    throw fail("invalid_signature", "X-Signature-Ed25519 does not match the body");
  const now = (ctx as { now?: number }).now ?? Date.now();
  if (Math.abs(now - Number(input.timestamp) * 1000) > 300_000) throw fail("invalid_signature", "the interaction is more than 5 minutes old");
  let interaction: any;
  try {
    interaction = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  return { type: TYPE[interaction.type] ?? "other", isPing: interaction.type === 1, interaction };
}
