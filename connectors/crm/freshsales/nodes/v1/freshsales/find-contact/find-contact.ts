// freshsales/find-contact@1: Finds the contacts with an address.
import { call, type Ctx, contactOf } from "../lib/client.ts";

type Input = { email: string };
type Output = {
  contacts: { id: string; firstName: string; lastName: string; email: string | null; phone: string | null; jobTitle: string | null }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/lookup", { query: { q: input.email, f: "email", entities: "contact" } });
  return { contacts: (data.contacts?.contacts ?? []).map(contactOf) };
}
