// mailerlite/upsert-subscriber@1: Adds a subscriber, or updates the one with that address: what is left out stays
// as it was.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  email: string;
  fields?: Record<string, unknown>;
  groups?: string[];
  status?: "active" | "unsubscribed" | "unconfirmed";
};
type Output = { id: string; email: string; status: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/subscribers", { json: { email: input.email, fields: input.fields, groups: input.groups, status: input.status } });
  return { id: data.data.id, email: data.data.email, status: data.data.status };
}
