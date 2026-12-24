// cloudflare/get-value@1: Reads a key of a Workers KV namespace.
import { call, type Ctx, accountOf } from "../lib/client.ts";

type Input = { namespaceId: string; key: string };
type Output = { value: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  try {
    const { bytes } = await call(ctx, "GET", `/accounts/${encodeURIComponent(accountOf(ctx))}/storage/kv/namespaces/${encodeURIComponent(input.namespaceId)}/values/${encodeURIComponent(input.key)}`);
    return { value: new TextDecoder().decode(bytes) };
  } catch (e: any) {
    if (e.code !== "not_found" || !/key not found/i.test(e.message)) throw e;
    return { value: null };
  }
}
