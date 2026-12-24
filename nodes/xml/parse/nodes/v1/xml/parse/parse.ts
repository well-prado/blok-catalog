// xml/parse@1: XML into JSON. Pure: no connection, no effect. A DOCTYPE is refused: it can declare entities that grow
// without end or name files, and no data document needs one.
import { XMLParser, XMLValidator } from "fast-xml-parser";

type Input = { xml: string; list?: string[]; keepPrefix?: boolean };

const invalid = (message: string) => Object.assign(new Error(message), { code: "invalid_input" });

export default async function execute(input: Input): Promise<{ value: unknown }> {
  if (/<!DOCTYPE/i.test(input.xml)) throw invalid("a document with a DOCTYPE is refused");
  const valid = XMLValidator.validate(input.xml);
  if (valid !== true) throw invalid(`not XML: ${valid.err.msg} (line ${valid.err.line})`);
  const lists = new Set(input.list);
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@",
    ignoreDeclaration: true,
    ignorePiTags: true,
    parseTagValue: false,
    parseAttributeValue: false,
    removeNSPrefix: !input.keepPrefix,
    isArray: (name) => lists.has(name),
  });
  return { value: parser.parse(input.xml) };
}
