// sendy/subscribe@1: Adds somebody to a list, or updates them; who is already subscribed is fine.
import { call, type Ctx, lineOf, refuse } from "../lib/client.ts";

type Input = {
  listId: string;
  email: string;
  name?: string;
  country?: string;
  ip?: string;
  consent?: boolean;
  skipConfirmation?: boolean;
  fields?: Record<string, unknown>;
};
type Output = { status: "subscribed" | "already_subscribed" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { bytes } = await call(ctx, "POST", "/subscribe", {
    form: {
      ...(input.fields as Record<string, any>), list: input.listId, email: input.email, name: input.name, country: input.country, ipaddress: input.ip, gdpr: input.consent || undefined,
      silent: input.skipConfirmation || undefined,
    },
  });
  const line = lineOf(bytes);
  if (/^already subscribed/i.test(line)) return { status: "already_subscribed" };
  if (!/^(1|true)$/i.test(line)) throw refuse(line);
  return { status: "subscribed" };
}
