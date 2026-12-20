// The hand-written SigV4 against AWS's published examples: the aws-sig-v4-test-suite's get-vanilla and post-vanilla
// cases, and the IAM ListUsers example and derived signing key of the "Create a signed AWS API request" guide.
import { expect, test } from "bun:test";
import { amzDate, canonicalRequest, sign, signingKey } from "../nodes/v1/aws-kms/lib/sigv4";

// AWS's documented example credentials (not a real key).
const creds = { accessKeyId: "AKIDEXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY" };
const now = new Date("2015-08-30T12:36:00Z");

test("x-amz-date is the basic ISO 8601 form", () => {
  expect(amzDate(now)).toBe("20150830T123600Z");
});

test("the derived signing key matches AWS's example", () => {
  expect(signingKey(creds.secretAccessKey, "20150830", "us-east-1", "iam").toString("hex")).toBe("c4afb1cc5771d871763a393e44b703571b55cc28424d1a5e86da6ed3c154a4b9");
});

test("get-vanilla", () => {
  const h = sign({ method: "GET", url: "https://example.amazonaws.com/", headers: {}, body: "" }, creds, "us-east-1", "service", now);
  expect(h.authorization).toBe(
    "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31",
  );
});

test("post-vanilla", () => {
  const h = sign({ method: "POST", url: "https://example.amazonaws.com/", headers: {}, body: "" }, creds, "us-east-1", "service", now);
  expect(h.authorization).toEndWith("Signature=5da7c1a2acd57cee7505fc6676e4e544621c30862966e37dddb68e92efbe5d6b");
});

test("the IAM ListUsers example: a query string and a signed content-type", () => {
  const req = { method: "GET", url: "https://iam.amazonaws.com/?Version=2010-05-08&Action=ListUsers", headers: { "Content-Type": "application/x-www-form-urlencoded; charset=utf-8" }, body: "" };
  const h = sign(req, creds, "us-east-1", "iam", now);
  expect(h.authorization).toBe(
    "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/iam/aws4_request, SignedHeaders=content-type;host;x-amz-date, Signature=5d672d79c15b13162d9279b0855cfba6789a8edb4c82c400e06b5924a6f2b5d7",
  );
  // Query parameters sorted, the empty body's hash last.
  expect(canonicalRequest({ ...req, headers: { ...req.headers, host: "iam.amazonaws.com", "x-amz-date": "20150830T123600Z" } }).text).toBe(
    [
      "GET",
      "/",
      "Action=ListUsers&Version=2010-05-08",
      "content-type:application/x-www-form-urlencoded; charset=utf-8",
      "host:iam.amazonaws.com",
      "x-amz-date:20150830T123600Z",
      "",
      "content-type;host;x-amz-date",
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    ].join("\n"),
  );
});

test("a session token is sent and signed", () => {
  const h = sign({ method: "POST", url: "https://kms.us-east-1.amazonaws.com/", headers: {}, body: "{}" }, { ...creds, sessionToken: "tok" }, "us-east-1", "kms", now);
  expect(h["x-amz-security-token"]).toBe("tok");
  expect(h.authorization).toContain("SignedHeaders=host;x-amz-date;x-amz-security-token,");
});

test("a different secret gives a different signature", () => {
  const a = sign({ method: "POST", url: "https://kms.us-east-1.amazonaws.com/", headers: {}, body: "{}" }, creds, "us-east-1", "kms", now);
  const b = sign({ method: "POST", url: "https://kms.us-east-1.amazonaws.com/", headers: {}, body: "{}" }, { ...creds, secretAccessKey: "other" }, "us-east-1", "kms", now);
  expect(a.authorization).not.toBe(b.authorization);
});
