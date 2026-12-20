// zapsign/send@1 (implements esign/send@1): POST /api/v1/docs/ with the PDF in base64_pdf and its signers, in one
// call; ZapSign emails each signer and answers each one's sign_url. ZapSign takes no idempotency key (external_id is
// only a label, ctx.stepKey here), so a step that has started before (ctx.stepStarts > 1) sends nothing and answers
// status maybe_sent, as telegram does.
import { fail, signersOf, token, zapsign, type SignerOut, type ZapsignCtx } from "../lib/client.ts";

type Input = {
  document: { filename: string; contentBase64: string };
  signers: { name: string; email: string; phone?: string }[];
  name?: string;
  message?: string;
  deadline?: string;
  lang?: "pt-br" | "en" | "es";
};
type Output = {
  envelopeId?: string;
  status: "sent" | "maybe_sent";
  providerStatus?: string;
  signUrl?: string;
  signers?: SignerOut[];
};

// "+5511999998888" (Brazil) or "+<country> <number>" to ZapSign's phone_country and phone_number.
export function phone(p: string): { phone_country: string; phone_number: string } {
  const spaced = /^\+(\d{1,3})[\s-]+([\d\s-]{6,})$/.exec(p.trim());
  if (spaced) return { phone_country: spaced[1]!, phone_number: spaced[2]!.replace(/\D/g, "") };
  const br = /^\+55(\d{10,11})$/.exec(p.replace(/[\s()-]/g, ""));
  if (br) return { phone_country: "55", phone_number: br[1]! };
  throw fail("invalid_input", `phone ${p}: give +55 and the number, or +<country> <number>`);
}

export default async function execute(input: Input, ctx: ZapsignCtx): Promise<Output> {
  token(ctx);
  if (!input.signers?.length) throw fail("invalid_input", "signers needs at least one signer");
  if (!/\.pdf$/i.test(input.document.filename)) throw fail("invalid_input", "ZapSign's upload takes a PDF: the filename must end in .pdf");
  const signers = input.signers.map((s) => ({
    name: s.name,
    email: s.email,
    send_automatic_email: true,
    ...(s.phone ? phone(s.phone) : {}),
  }));
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };

  const doc = await zapsign(ctx, "POST", "/api/v1/docs/", {
    body: {
      name: input.name ?? input.document.filename,
      base64_pdf: input.document.contentBase64,
      lang: input.lang ?? "pt-br",
      signers,
      ...(input.message ? { custom_message: input.message } : {}),
      ...(input.deadline ? { date_limit_to_sign: input.deadline } : {}),
      ...(ctx.stepKey ? { external_id: ctx.stepKey } : {}),
    },
    maybe: "; the document may have been created and sent to the signers",
  });
  const out = signersOf(doc);
  return {
    envelopeId: String(doc?.token ?? ""),
    status: "sent",
    providerStatus: String(doc?.status ?? "pending"),
    ...(out[0]?.signUrl ? { signUrl: out[0].signUrl } : {}),
    signers: out,
  };
}
