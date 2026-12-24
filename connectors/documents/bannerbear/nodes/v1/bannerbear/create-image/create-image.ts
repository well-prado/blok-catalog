// bannerbear/create-image@1: Starts an image from a template, with its layers changed.
import { call, type Ctx, imageOf } from "../lib/client.ts";

type Input = {
  template: string;
  objects: { name: string; text?: string; imageUrl?: string; color?: string; hide?: boolean }[];
  metadata?: string;
};
type Output = {
  id: string;
  status: "pending" | "completed" | "failed";
  png: string | null;
  jpg: string | null;
  pdf: string | null;
  error: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const objects = input.objects.map((x) => ({ name: x.name, text: x.text, image_url: x.imageUrl, color: x.color, hide: x.hide }));
  const { data } = await call(ctx, "POST", "/images", { json: { template: input.template, modifications: { objects }, metadata: input.metadata } });
  return imageOf(data);
}
