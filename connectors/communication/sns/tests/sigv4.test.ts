// The hand-written SigV4 signer against AWS's published test vectors (the IAM ListUsers example of the "Create a
// signed AWS API request" guide, and get-vanilla / post-x-www-form-urlencoded of the aws-sig-v4-test-suite), and the
// changes that must change a signature.
import { describe, expect, test } from "bun:test";
import { signV4 } from "../nodes/v1/sns/send-sms/sigv4";

// AWS's own example credentials, published with the test suite: not a real key.
const creds = { accessKeyId: "AKIDEXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY" };
const date = new Date("2015-08-30T12:36:00Z");
const sig = (h: Record<string, string>) => /Signature=([0-9a-f]{64})$/.exec(h.authorization!)![1];

describe("AWS test vectors", () => {
  test("IAM ListUsers (GET with a query string)", () => {
    const h = signV4({
      method: "GET",
      url: "https://iam.amazonaws.com/?Action=ListUsers&Version=2010-05-08",
      headers: { "content-type": "application/x-www-form-urlencoded; charset=utf-8" },
      body: "",
      service: "iam",
      region: "us-east-1",
      date,
      ...creds,
    });
    expect(h["x-amz-date"]).toBe("20150830T123600Z");
    expect(h.authorization).toBe(
      "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/iam/aws4_request, " +
        "SignedHeaders=content-type;host;x-amz-date, " +
        "Signature=5d672d79c15b13162d9279b0855cfba6789a8edb4c82c400e06b5924a6f2b5d7",
    );
  });

  test("get-vanilla", () => {
    const h = signV4({ method: "GET", url: "https://example.amazonaws.com/", headers: {}, body: "", service: "service", region: "us-east-1", date, ...creds });
    expect(h.authorization).toBe(
      "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, " +
        "Signature=5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31",
    );
  });

  test("post-x-www-form-urlencoded", () => {
    const h = signV4({
      method: "POST",
      url: "https://example.amazonaws.com/",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "Param1=value1",
      service: "service",
      region: "us-east-1",
      date,
      ...creds,
    });
    expect(sig(h)).toBe("ff11897932ad3f4e8b18135d722051e5ac45fc38421b1da7b9d196a0fe09473a");
  });
});

describe("what the signature covers", () => {
  const base = { method: "POST", url: "https://sns.us-east-1.amazonaws.com/", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "Action=Publish", service: "sns", region: "us-east-1", date, ...creds };
  const ref = sig(signV4(base));

  test("the body, the secret, the region, the date and the host each change it", () => {
    expect(sig(signV4({ ...base, body: "Action=Publish&x=1" }))).not.toBe(ref);
    expect(sig(signV4({ ...base, secretAccessKey: "other" }))).not.toBe(ref);
    expect(sig(signV4({ ...base, region: "sa-east-1" }))).not.toBe(ref);
    expect(sig(signV4({ ...base, date: new Date("2015-08-30T12:36:01Z") }))).not.toBe(ref);
    expect(sig(signV4({ ...base, url: "https://sns.us-east-2.amazonaws.com/" }))).not.toBe(ref);
  });

  test("a session token is sent and signed", () => {
    const h = signV4({ ...base, sessionToken: "session-token-example" });
    expect(h["x-amz-security-token"]).toBe("session-token-example");
    expect(h.authorization).toContain("SignedHeaders=content-type;host;x-amz-date;x-amz-security-token,");
    expect(sig(h)).not.toBe(ref);
  });

  test("headers are signed in sorted order, whatever order they come in", () => {
    const h = signV4({ ...base, headers: { "x-amz-target": "x", "Content-Type": "application/x-www-form-urlencoded" } });
    expect(h.authorization).toContain("SignedHeaders=content-type;host;x-amz-date;x-amz-target,");
    expect(sig(h)).toBe(sig(signV4({ ...base, headers: { "content-type": "application/x-www-form-urlencoded", "x-amz-target": "x" } })));
  });

  test("query parameters are signed sorted: the IAM vector with its query reversed signs the same", () => {
    const h = signV4({
      method: "GET",
      url: "https://iam.amazonaws.com/?Version=2010-05-08&Action=ListUsers",
      headers: { "content-type": "application/x-www-form-urlencoded; charset=utf-8" },
      body: "",
      service: "iam",
      region: "us-east-1",
      date,
      ...creds,
    });
    expect(sig(h)).toBe("5d672d79c15b13162d9279b0855cfba6789a8edb4c82c400e06b5924a6f2b5d7");
  });

  test("a port is part of the signed host", () => {
    expect(signV4({ ...base, url: "http://127.0.0.1:4566/" }).host).toBe("127.0.0.1:4566");
  });
});
