// egoi/update-contact@1: Changes a contact; what is left out stays.
import { call, type Ctx, baseOf, extraOf } from "../lib/client.ts";

type Input = {
  listId: number;
  id: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  cellphone?: string;
  language?: "en" | "pt" | "br" | "es" | "de" | "hu" | "fr";
  birthDate?: string;
  fields?: { id: number; value: string }[];
};
type Output = { id: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "PATCH", `/lists/${input.listId}/contacts/${encodeURIComponent(input.id)}`, { json: { base: baseOf(input), extra: extraOf(input.fields) } });
  return { id: data.contact_id };
}
