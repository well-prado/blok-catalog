// grist/add-records@1: Adds records.
// Grist takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, recordsPath } from "../lib/client.ts";

type Input = { docId: string; table: string; records: Record<string, unknown>[] };
type Output = { status: "created" | "maybe_created"; ids?: number[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", recordsPath(input), { json: { records: input.records.map((fields) => ({ fields })) }, write: true });
  return { status: "created", ids: data.records.map((r: any) => r.id) };
}
