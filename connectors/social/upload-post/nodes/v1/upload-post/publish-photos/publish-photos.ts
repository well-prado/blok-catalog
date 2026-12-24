// upload-post/publish-photos@1: Posts photos from public addresses, a carousel when there are many. A repeated
// step posts once.
import { call, type Ctx, idempotent } from "../lib/client.ts";

type Input = {
  profile: string;
  platforms: string[];
  photoUrls: string[];
  title?: string;
  description?: string;
  scheduledAt?: string;
  timezone?: string;
  firstComment?: string;
  reference?: string;
  options?: Record<string, unknown>;
};
type Output = { status: "started" | "scheduled"; requestId: string | null; jobId: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/api/upload_photos", {
    json: {
      ...input.options, user: input.profile, platform: input.platforms, title: input.title, description: input.description, photos: input.photoUrls, scheduled_date: input.scheduledAt,
      timezone: input.timezone, first_comment: input.firstComment, external_id: input.reference, async_upload: true,
    },
    headers: idempotent(ctx),
  });
  return { status: data.job_id ? "scheduled" : "started", requestId: data.request_id ?? null, jobId: data.job_id ?? null };
}
