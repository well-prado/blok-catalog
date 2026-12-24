// google-admin/update-user@1: Suspends a user, lets them in again, or changes their name or unit.
import { call, type Ctx, userPath, userOf } from "../lib/client.ts";

type Input = { user: string; suspended?: boolean; firstName?: string; lastName?: string; orgUnit?: string };
type Output = {
  user: { id: string; email: string; firstName: string; lastName: string; suspended: boolean; admin: boolean; orgUnit: string; lastLoginAt: string | null };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const name = input.firstName === undefined && input.lastName === undefined ? undefined : { givenName: input.firstName, familyName: input.lastName };
  return { user: userOf((await call(ctx, "PATCH", userPath(input.user), { json: { suspended: input.suspended, name, orgUnitPath: input.orgUnit } })).data) };
}
