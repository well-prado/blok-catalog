// customer-io/identify@1: Adds a person, or updates the one with that id: attributes left out stay as they were.
import { call, type Ctx } from "../lib/client.ts";

type Input = { personId: string; attributes?: Record<string, unknown> };
type Output = { updated: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "PUT", `/api/v1/customers/${encodeURIComponent(input.personId)}`, { json: input.attributes ?? {} });
  return { updated: true };
}
