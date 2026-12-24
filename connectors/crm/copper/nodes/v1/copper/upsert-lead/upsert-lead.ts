// copper/upsert-lead@1: Saves a lead: the one with that e-mail is updated, else a new one is made.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  email: string;
  name: string;
  companyName?: string;
  phone?: string;
  details?: string;
  tags?: string[];
  monetaryValue?: number;
};
type Output = { id: string; name: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "PUT", "/leads/upsert", {
    json: {
      properties: {
        name: input.name, email: { email: input.email, category: "work" }, company_name: input.companyName, details: input.details, tags: input.tags, monetary_value: input.monetaryValue,
        phone_numbers: input.phone ? [{ number: input.phone, category: "work" }] : undefined,
      },
      match: { field_name: "email", field_value: input.email },
    },
  });
  return { id: String(data.id), name: data.name };
}
