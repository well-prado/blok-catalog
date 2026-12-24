// zendesk/upsert-user@1: Creates a person, or updates the one with this email or external id.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  name: string;
  email?: string;
  externalId?: string;
  phone?: string;
  organizationId?: number;
  tags?: string[];
  fields?: Record<string, unknown>;
};
type Output = { userId: number; email: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!input.email && !input.externalId) throw fail("invalid_input", "give email or externalId");
  const user = {
    name: input.name, email: input.email, external_id: input.externalId, phone: input.phone, organization_id: input.organizationId, tags: input.tags, user_fields: input.fields,
  };
  const { data } = await call(ctx, "POST", "/api/v2/users/create_or_update.json", { json: { user } });
  return { userId: data.user.id, email: data.user.email ?? null };
}
