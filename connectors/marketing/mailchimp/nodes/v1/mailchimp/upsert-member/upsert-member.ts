// mailchimp/upsert-member@1: Adds an address to an audience or updates its fields. An existing member keeps the
// subscription status it has unless status is given.
import { call, type Ctx, memberPath } from "../lib/client.ts";

type Input = {
  listId: string;
  email: string;
  statusIfNew?: "subscribed" | "pending" | "unsubscribed" | "transactional";
  status?: "subscribed" | "pending" | "unsubscribed" | "cleaned";
  mergeFields?: Record<string, unknown>;
  language?: string;
};
type Output = { id: string; memberStatus: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "PUT", memberPath(input.listId, input.email), {
    json: {
      email_address: input.email, status_if_new: input.statusIfNew ?? "pending", status: input.status,
      merge_fields: input.mergeFields, language: input.language,
    },
  });
  return { id: data.id, memberStatus: data.status };
}
