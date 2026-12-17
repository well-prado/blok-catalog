// asaas/create-customer@1: creates an Asaas customer. Asaas takes no idempotency key, so externalReference is
// ctx.stepKey when none is given, and a step that has started before looks the customer up by it first. A duplicate
// customer charges nobody, so when a full list shows none it is created.
import { asaas, type Ctx, raise } from "../lib/client";

type Input = { name: string; cpfCnpj: string; email?: string; mobilePhone?: string; externalReference?: string; notificationDisabled?: boolean };

const toCustomer = (c: any) => ({
  customerId: String(c.id),
  name: String(c.name),
  cpfCnpj: String(c.cpfCnpj),
  email: c.email ?? null,
  externalReference: c.externalReference ?? null,
});

export default async function execute(input: Input, ctx: Ctx) {
  const api = asaas(ctx);
  const ref = input.externalReference ?? ctx.stepKey ?? undefined;
  if ((ctx.stepStarts ?? 1) > 1 && ref) {
    const found = await api.byReference("/customers", ref);
    if (found) return toCustomer(found);
  }
  const r = await api.call("POST", "/customers", { ...input, externalReference: ref });
  if (r.kind === "ok" && r.body?.id) return toCustomer(r.body);
  raise(r, true);
}
