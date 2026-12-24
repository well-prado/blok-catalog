// egoi/add-contact@1: A list has an address once: a repeat is refused with conflict and adds nobody.
import { call, fail, type Ctx, baseOf, extraOf } from "../lib/client.ts";

type Input = {
  listId: number;
  email?: string;
  firstName?: string;
  lastName?: string;
  cellphone?: string;
  language?: "en" | "pt" | "br" | "es" | "de" | "hu" | "fr";
  birthDate?: string;
  fields?: { id: number; value: string }[];
  status?: "active" | "inactive" | "unconfirmed";
};
type Output = { id: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!input.email && !input.cellphone) throw fail("invalid_input", "give email or cellphone");
  const { data } = await call(ctx, "POST", `/lists/${input.listId}/contacts`, { json: { base: baseOf({ ...input, status: input.status ?? "active" }), extra: extraOf(input.fields) } });
  return { id: data.contact_id };
}
