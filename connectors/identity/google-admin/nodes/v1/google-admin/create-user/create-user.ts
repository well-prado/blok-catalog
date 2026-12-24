// google-admin/create-user@1: The address is the user's key: a repeat is refused with conflict and makes nobody.
import { call, type Ctx, userOf } from "../lib/client.ts";

type Input = {
  email: string;
  firstName: string;
  lastName: string;
  password: string;
  keepPassword?: boolean;
  orgUnit?: string;
  recoveryEmail?: string;
};
type Output = {
  user: { id: string; email: string; firstName: string; lastName: string; suspended: boolean; admin: boolean; orgUnit: string; lastLoginAt: string | null };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/admin/directory/v1/users", {
    json: {
      primaryEmail: input.email, name: { givenName: input.firstName, familyName: input.lastName }, password: input.password, changePasswordAtNextLogin: !input.keepPassword,
      orgUnitPath: input.orgUnit, recoveryEmail: input.recoveryEmail,
    },
  });
  return { user: userOf(data) };
}
