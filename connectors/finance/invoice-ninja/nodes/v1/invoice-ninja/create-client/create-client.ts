// invoice-ninja/create-client@1: Adds a client with one contact.
// Invoice Ninja takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  name: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
  vatNumber?: string;
  currencyId?: string;
};
type Output = { status: "created" | "maybe_created"; id?: string; number?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/api/v1/clients", {
    json: {
      name: input.name, vat_number: input.vatNumber, contacts: [{ first_name: input.firstName, last_name: input.lastName, email: input.email, phone: input.phone, send_email: true }],
      settings: input.currencyId ? { currency_id: input.currencyId } : undefined,
    },
    write: true,
  });
  return { status: "created", id: data.data.id, number: data.data.number ?? "" };
}
