// egoi/find-contact@1: Finds a contact in every list by address or phone.
import { call, type Ctx } from "../lib/client.ts";

type Input = { value: string; by?: "email" | "cellphone" | "phone" };
type Output = { found: { id: string; listId: number }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/contacts/search", { query: { type: input.by ?? "email", contact: input.value } });
  return { found: (data.items ?? []).map((x: any) => ({ id: x.contact_id, listId: x.list_id })) };
}
