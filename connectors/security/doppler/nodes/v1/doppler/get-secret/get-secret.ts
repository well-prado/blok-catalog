// doppler/get-secret@1: reads one secret's value from Doppler (GET /v3/configs/config/secret?name=), its computed value
// (references to other secrets resolved). The value is a secret: list it in blok.json "redact" (see the README).
import { doppler, fail, NAME, scope, type Ctx } from "../lib/client.ts";

type Input = { name: string; project?: string; config?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<{ name: string; value: string }> {
  const get = doppler(ctx);
  if (!NAME.test(String(input.name ?? ""))) throw fail("invalid_input", "name must be a secret name (letters, digits and _)");
  const body = await get("/configs/config/secret", { name: input.name, ...scope(input) });
  const value = body?.value?.computed ?? body?.value?.raw;
  if (typeof value !== "string") throw fail("not_found", `Doppler answered no value for ${input.name}`);
  return { name: String(body.name ?? input.name), value };
}
