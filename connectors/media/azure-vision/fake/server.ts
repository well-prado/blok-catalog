// A fake Azure AI Vision Image Analysis 4.0 (analyze with features=read) on the shared fake-http kit.
// Run alone: bun fake/server.ts   (prints its URL and key: bind them as the azureVision connection's endpoint and key)
// Answers follow the 2024-02-01 shape: {modelVersion, metadata: {width, height}, readResult: {blocks: [{lines: [{text,
// boundingPolygon, words}]}]}}; failures {error: {code, message, innererror?}}.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_KEY = "fake-azure-vision-key";
export const PATH = "/computervision/imageanalysis:analyze";

const poly = (x: number, y: number, w: number, h: number) => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];
const word = (text: string, x: number, y: number, confidence: number) => ({ text, boundingPolygon: poly(x, y, 10 * text.length, 20), confidence });

export const RECEIPT = {
  modelVersion: "2023-10-01",
  metadata: { width: 640, height: 480 },
  readResult: {
    blocks: [
      {
        lines: [
          { text: "BLOK CAFÉ", boundingPolygon: poly(10, 10, 100, 20), words: [word("BLOK", 10, 10, 0.99), word("CAFÉ", 60, 10, 0.97)] },
          { text: "Total R$ 12,50", boundingPolygon: poly(10, 40, 140, 20), words: [word("Total", 10, 40, 0.995), word("R$", 70, 40, 0.9), word("12,50", 100, 40, 0.98)] },
        ],
      },
    ],
  },
};

const error = (status: number, code: string, message: string, inner?: string) =>
  Response.json({ error: inner ? { code, message, innererror: { code: inner, message } } : { code, message } }, { status });

export function startFakeAzureVision() {
  return startFakeHttp((req) => {
    if (req.method !== "POST" || req.path !== PATH) return error(404, "404", "Resource not found");
    if (req.headers.get("ocp-apim-subscription-key") !== FAKE_KEY)
      return error(401, "401", "Access denied due to invalid subscription key or wrong API endpoint. Make sure to provide a valid key for an active subscription and use a correct regional API endpoint for your resource.");
    if (req.query.get("api-version") !== "2024-02-01" || req.query.get("features") !== "read")
      return error(400, "InvalidRequest", "The requested features or api-version are not supported.", "NotSupportedFeature");
    const type = req.headers.get("content-type") ?? "";
    if (type.startsWith("application/json")) {
      if (!/^https?:\/\//.test(req.body?.url ?? "")) return error(400, "InvalidRequest", "Image URL is badly formatted.", "InvalidImageUrl");
      if (/blank/.test(req.body.url)) return Response.json({ modelVersion: "2023-10-01", metadata: { width: 10, height: 10 }, readResult: { blocks: [] } });
      return Response.json(RECEIPT);
    }
    // Bytes: the kit hands back the body as text; an empty or tiny body is not an image.
    if (!req.body || String(req.body).length < 4) return error(400, "InvalidRequest", "The image size is not allowed to be zero or larger than 20971520 bytes.", "InvalidImageSize");
    return Response.json(RECEIPT);
  });
}

if (import.meta.main) {
  const fake = startFakeAzureVision();
  console.log(`fake Azure AI Vision on ${fake.url}  (key: ${FAKE_KEY})`);
}
