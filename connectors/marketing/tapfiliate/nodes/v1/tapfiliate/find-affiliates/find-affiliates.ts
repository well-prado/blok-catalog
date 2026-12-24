// tapfiliate/find-affiliates@1: Finds affiliates by address or referral code; without either, the newest 25.
import { call, type Ctx } from "../lib/client.ts";

type Input = { email?: string; referralCode?: string; page?: number };
type Output = { affiliates: { id: string; firstName: string; lastName: string; email: string; createdAt: string }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/affiliates/", { query: { email: input.email, referral_code: input.referralCode, page: input.page } });
  return { affiliates: data.map((x: any) => ({ id: x.id, firstName: x.firstname ?? "", lastName: x.lastname ?? "", email: x.email, createdAt: x.created_at ?? "" })) };
}
