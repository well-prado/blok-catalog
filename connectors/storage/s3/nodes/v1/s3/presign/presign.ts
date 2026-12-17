// s3/presign@1: signs a time-limited GET or PUT URL for one object with Bun's built-in S3 client. The signature is
// computed here from the step's `s3` connection: no request goes out and nothing changes, so it has no effects.
import { S3Client } from "bun";

type Input = { key: string; method?: "GET" | "PUT"; expiresIn?: number };
type Conn = { accessKeyId?: string; secretAccessKey?: string; bucket?: string; region?: string; endpoint?: string };
type Ctx = { connections?: { s3?: Conn } };
type Output = { url: string; method: "GET" | "PUT"; expiresAt: string };

function client(conn: Conn = {}) {
  for (const f of ["accessKeyId", "secretAccessKey", "bucket"] as const)
    if (!conn[f]) throw new Error(`the s3 connection has no ${f} field`);
  const { accessKeyId, secretAccessKey, bucket, region, endpoint } = conn;
  return new S3Client({ accessKeyId, secretAccessKey, bucket, region, endpoint });
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const method = input.method ?? "GET";
  const expiresIn = input.expiresIn ?? 3600;
  const expiresAt = new Date(Date.now() + expiresIn * 1000).toISOString();
  const url = client(ctx.connections?.s3).presign(input.key, { method, expiresIn });
  return { url, method, expiresAt };
}
