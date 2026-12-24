// A fake Amazon Textract on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the textract connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ __type: "com.amazonaws#FakeException", message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/", (req) => {
    const answers: Record<string, unknown> = {
      "Textract.DetectDocumentText": { DocumentMetadata: { Pages: 1 }, Blocks: [{ BlockType: "PAGE" }, { BlockType: "LINE", Text: "Total 12.50", Confidence: 99.5 }, { BlockType: "WORD", Text: "Total" }, { BlockType: "LINE", Text: "Thanks", Confidence: 98.5 }] },
      "Textract.AnalyzeExpense": { DocumentMetadata: { Pages: 1 }, ExpenseDocuments: [{ SummaryFields: [{ Type: { Text: "TOTAL", Confidence: 99.5 }, LabelDetection: { Text: "Total" }, ValueDetection: { Text: "12.50", Confidence: 98.5 } }], LineItemGroups: [{ LineItems: [{ LineItemExpenseFields: [{ Type: { Text: "ITEM" }, ValueDetection: { Text: "Coffee" } }, { Type: { Text: "PRICE" }, ValueDetection: { Text: "12.50" } }] }] }] }] },
    };
    return Response.json(answers[req.headers.get("x-amz-target")!]);
  }],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => (req.headers.get("authorization") ?? "").startsWith("AWS4-HMAC-SHA256 Credential=fake-textract-accesskeyid/");

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Amazon Textract on ${startFake().url}`);
