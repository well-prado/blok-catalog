// copper/create-person@1: Adds a person.
// Copper takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, personOf } from "../lib/client.ts";

type Input = {
  name: string;
  email?: string;
  phone?: string;
  title?: string;
  companyId?: number;
  details?: string;
  tags?: string[];
  customFields?: { id: number; value: unknown }[];
};
type Output = {
  status: "created" | "maybe_created";
  person?: { id: string; name: string; title: string | null; companyName: string | null; emails: string[]; phones: string[] };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/people", {
    json: {
      name: input.name, emails: input.email ? [{ email: input.email, category: "work" }] : undefined, phone_numbers: input.phone ? [{ number: input.phone, category: "work" }] : undefined,
      title: input.title, company_id: input.companyId, details: input.details, tags: input.tags,
      custom_fields: input.customFields?.map((f) => ({ custom_field_definition_id: f.id, value: f.value })),
    },
    write: true,
  });
  return { status: "created", person: personOf(data) };
}
