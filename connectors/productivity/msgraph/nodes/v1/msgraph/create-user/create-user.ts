// msgraph/create-user@1: Creates somebody in Entra ID, with a first password to change; a name that is taken is
// refused.
import { graph, type GraphCtx as Ctx } from "../lib/client.ts";

type Input = {
  userName: string;
  name: string;
  password: string;
  keepPassword?: boolean;
  firstName?: string;
  lastName?: string;
  jobTitle?: string;
  department?: string;
  usageLocation?: string;
};
type Output = { id: string; userName: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { body } = await graph(ctx, "POST", "/v1.0/users", {
    body: {
      accountEnabled: true, displayName: input.name, userPrincipalName: input.userName, mailNickname: input.userName.split("@")[0]!.replace(/[^A-Za-z0-9._-]/g, ""),
      passwordProfile: { password: input.password, forceChangePasswordNextSignIn: !input.keepPassword }, givenName: input.firstName, surname: input.lastName, jobTitle: input.jobTitle,
      department: input.department, usageLocation: input.usageLocation,
    },
  });
  return { id: body.id, userName: body.userPrincipalName };
}
