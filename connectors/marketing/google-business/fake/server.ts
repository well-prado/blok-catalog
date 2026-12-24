// A fake Google Business Profile on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the google connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { code: status, message, status: "FAKE" } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/v1/accounts", () => Response.json({ accounts: [{ name: "accounts/1", accountName: "Acme", type: "LOCATION_GROUP" }] })],
  ["GET", "/v1/accounts/1/locations", () => Response.json({ locations: [{ name: "locations/2", title: "Acme", phoneNumbers: { primaryPhone: "+55 11 4000-0000" }, storefrontAddress: { addressLines: ["Rua A, 1"], locality: "São Paulo", regionCode: "BR" }, metadata: { mapsUri: "https://maps.google.com/x" } }] })],
  ["GET", "/v4/accounts/1/locations/2/reviews", () => Response.json({ reviews: [{ name: "accounts/1/locations/2/reviews/r1", reviewId: "r1", reviewer: { displayName: "Bia" }, starRating: "FOUR", comment: "Good", createTime: "2026-01-01T00:00:00Z", updateTime: "2026-01-01T00:00:00Z" }], averageRating: 4, totalReviewCount: 1 })],
  ["PUT", "/v4/accounts/1/locations/2/reviews/r1/reply", () => Response.json({ comment: "Thank you!", updateTime: "2026-01-01T00:00:00Z" })],
  ["POST", "/v4/accounts/1/locations/2/localPosts", () => Response.json({ name: "accounts/1/locations/2/localPosts/9", searchUrl: "https://local.google.com/x", state: "PROCESSING" })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-google-business-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Google Business Profile on ${startFake().url}`);
