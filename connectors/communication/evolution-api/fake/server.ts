// A fake Evolution API on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the evolution-api connection's serverUrl)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ status, error: "Refused", response: { message: [message] } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/message/sendText/loja", () => Response.json({ key: { remoteJid: "5511999999999@s.whatsapp.net", fromMe: true, id: "M1" }, message: {}, messageTimestamp: 1770000000, status: "PENDING" }, { status: 201 })],
  ["POST", "/message/sendMedia/loja", () => Response.json({ key: { remoteJid: "5511999999999@s.whatsapp.net", fromMe: true, id: "M2" }, message: {}, messageTimestamp: 1770000000, status: "PENDING" }, { status: 201 })],
  ["POST", "/message/sendWhatsAppAudio/loja", () => Response.json({ key: { remoteJid: "5511999999999@s.whatsapp.net", fromMe: true, id: "M3" }, message: {}, messageTimestamp: 1770000000, status: "PENDING" }, { status: 201 })],
  ["POST", "/chat/whatsappNumbers/loja", () => Response.json([{ exists: true, jid: "5511999999999@s.whatsapp.net", number: "5511999999999" }])],
  ["POST", "/instance/create", () => Response.json({ instance: { instanceName: "loja", instanceId: "i1", integration: "WHATSAPP-BAILEYS", status: "close" }, hash: "hidden", settings: {} }, { status: 201 })],
  ["GET", "/instance/connectionState/loja", () => Response.json({ instance: { instanceName: "loja", state: "open" } })],
  ["GET", "/instance/connect/loja", () => Response.json({ pairingCode: null, code: "2@abc", base64: "data:image/png;base64,aGk=", count: 1 })],
  ["POST", "/webhook/set/loja", () => Response.json({ id: "w1", url: "https://app.example.com/whatsapp", enabled: true, events: ["MESSAGES_UPSERT"] }, { status: 201 })],
  ["POST", "/chat/findMessages/loja", () => Response.json({ messages: { total: 1, pages: 1, currentPage: 1, records: [{ id: "r1", key: { id: "M1", fromMe: false, remoteJid: "5511999999999@s.whatsapp.net" }, pushName: "Ana", messageType: "conversation", message: { conversation: "Oi" }, messageTimestamp: 1770000000 }] } })],
  ["GET", "/group/fetchAllGroups/loja", () => Response.json([{ id: "1203@g.us", subject: "Clientes", size: 12 }])],
  ["POST", "/chat/getBase64FromMediaMessage/loja", () => Response.json({ mediaType: "imageMessage", fileName: "a.jpg", mimetype: "image/jpeg", base64: "aGk=" }, { status: 201 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("apikey") === "fake-evolution-api-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Evolution API on ${startFake().url}`);
