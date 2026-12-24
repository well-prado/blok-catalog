// upload-post/list-profiles@1: Lists the profiles and the social accounts connected to each.
import { call, type Ctx } from "../lib/client.ts";

type Input = {  };
type Output = { profiles: { profile: string; accounts: { platform: string; name: string }[] }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/api/uploadposts/users");
  return {
    profiles: (data.profiles ?? []).map((p: any) => ({
      profile: p.username, // a platform that is not connected comes as ""
      accounts: Object.entries<any>(p.social_accounts ?? {}).filter(([, x]) => x).map(([platform, x]) => ({ platform, name: x.handle ?? x.username ?? x.display_name ?? "" })),
    })),
  };
}
