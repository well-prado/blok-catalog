// kit/upsert-subscriber@1: Adds a subscriber, or updates the one with that address.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  email: string;
  firstName?: string;
  fields?: Record<string, unknown>;
  status?: "active" | "cancelled" | "bounced" | "complained" | "inactive";
};
type Output = { id: string; email: string; status: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/v4/subscribers", { json: { email_address: input.email, first_name: input.firstName, fields: input.fields, state: input.status } });
  return { id: String(data.subscriber.id), email: data.subscriber.email_address, status: data.subscriber.state };
}
