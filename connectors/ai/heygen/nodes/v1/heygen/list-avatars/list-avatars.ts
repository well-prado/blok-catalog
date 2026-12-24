// heygen/list-avatars@1: Lists the avatars' looks create-video takes, yours or HeyGen's.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  ownership?: "public" | "private";
  type?: "studio_avatar" | "digital_twin" | "photo_avatar";
  limit?: number;
  cursor?: string;
};
type Output = {
  avatars: { avatarId: string; name: string; type: string; gender: string | null; defaultVoiceId: string | null; previewUrl: string | null }[];
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/avatars/looks", {
    query: { ownership: input.ownership, avatar_type: input.type, limit: input.limit, token: input.cursor },
  });
  const avatars = (data.data ?? []).map((x: any) => ({
    avatarId: x.id, name: x.name ?? "", type: x.avatar_type, gender: x.gender ?? null, defaultVoiceId: x.default_voice_id ?? null, previewUrl: x.preview_image_url ?? null,
  }));
  return { avatars, cursor: data.has_more ? data.next_token ?? null : null };
}
