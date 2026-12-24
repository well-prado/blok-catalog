// instagram/create-media@1: Prepares an image, a reel, a story or a carousel from public URLs, and answers the
// container publish-media takes. Nothing shows until it is published.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  accountId: string;
  imageUrl?: string;
  videoUrl?: string;
  type?: "REELS" | "STORIES" | "CAROUSEL";
  children?: string[];
  caption?: string;
  altText?: string;
  carouselItem?: boolean;
};
type Output = { id: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ([input.imageUrl, input.videoUrl, input.children].filter(Boolean).length !== 1) throw fail("invalid_input", "give one of imageUrl, videoUrl or children");
  const { data } = await call(ctx, "POST", `/${encodeURIComponent(input.accountId)}/media`, {
    json: {
      image_url: input.imageUrl, video_url: input.videoUrl, caption: input.caption, alt_text: input.altText,
      media_type: input.children ? "CAROUSEL" : (input.type ?? (input.videoUrl ? (input.carouselItem ? "VIDEO" : "REELS") : undefined)),
      children: input.children?.join(","), is_carousel_item: input.carouselItem,
    },
  });
  return { id: data.id };
}
