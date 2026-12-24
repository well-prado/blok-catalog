// mailerlite/get-subscriber@1: Reads a subscriber by id or address.
import { call, type Ctx } from "../lib/client.ts";

type Input = { subscriber: string };
type Output = { id: string; email: string; status: string; fields: unknown; groups: { id: string; name: string }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = (await call(ctx, "GET", `/subscribers/${encodeURIComponent(input.subscriber)}`)).data;
  return { id: data.id, email: data.email, status: data.status, fields: data.fields ?? {}, groups: (data.groups ?? []).map((g: any) => ({ id: g.id, name: g.name })) };
}
