// cloudflare/set-value@1: Writes a key of a Workers KV namespace. The edge sees it within a minute.
import { call, type Ctx, accountOf } from "../lib/client.ts";

type Input = { namespaceId: string; key: string; value: string; expiresInSeconds?: number };
type Output = { written: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "PUT", `/accounts/${encodeURIComponent(accountOf(ctx))}/storage/kv/namespaces/${encodeURIComponent(input.namespaceId)}/values/${encodeURIComponent(input.key)}`, {
    query: { expiration_ttl: input.expiresInSeconds }, body: input.value, headers: { "content-type": "application/octet-stream" },
  });
  return { written: true };
}
