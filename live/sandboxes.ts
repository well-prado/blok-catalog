// Hosted services that hand out a temporary test account from one public API call: no sign-up, e-mail or key. Each run
// asks for a new one and leaves it unclaimed. Only what a service offers for this goes here (its /auth.md says so): a
// service that wants a person to sign up gets its account from a person.
import type { Service } from "./live";
import { PNG, same } from "./values";

const CLERK = "https://api.clerk.com/v1";
const EMAIL = "live+clerk_test@example.com"; // Clerk's test addresses: nothing is ever sent to one

let clerk = { userId: "", sessionToken: "" }; // what `up` made and `cases` needs

export const SANDBOXES: Record<string, Service> = {
  // https://clerk.com/auth.md: an accountless application, with development keys.
  clerk: {
    connector: "clerk",
    docker: false,
    async up(kit) {
      const app = await kit.json("POST", `${CLERK}/accountless_applications`, {});
      const auth = { authorization: `Bearer ${app.secret_key}` };
      const user = await kit.json("POST", `${CLERK}/users`, auth, { email_address: [EMAIL], first_name: "Ada", skip_password_requirement: true, public_metadata: { plan: "pro" } });
      const session = await kit.json("POST", `${CLERK}/sessions`, auth, { user_id: user.id });
      const { jwt } = await kit.json("POST", `${CLERK}/sessions/${session.id}/tokens`, auth, { expires_in_seconds: 600 });
      clerk = { userId: user.id, sessionToken: jwt };
      return { connection: { secretKey: app.secret_key, publishableKey: app.publishable_key }, bad: { secretKey: "sk_test_wrong" } };
    },
    async cases(call) {
      const { userId, sessionToken } = clerk;
      const user = await call("a user", "clerk/get-user@1", { userId });
      same("the user", [user?.primaryEmail, user?.firstName, user?.publicMetadata], [EMAIL, "Ada", { plan: "pro" }]);
      await call("no such user", "clerk/get-user@1", { userId: "user_nope" }, { fails: "not_found" });
      await call("a wrong key", "clerk/get-user@1", { userId }, { fails: "unauthorized", on: "bad" });
      const session = await call("a real session", "clerk/verify-session@1", { sessionToken });
      same("the session's user", session?.userId, userId);
      const [head, body, signature] = sessionToken.split(".") as [string, string, string];
      const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, "base64url").toString()), sub: "user_other" })).toString("base64url");
      await call("a forged session", "clerk/verify-session@1", { sessionToken: `${head}.${forged}.${signature}` }, { fails: "invalid_signature" });
    },
  },

  // https://cloudinary.com/auth.md: a claimable cloud, deleted after 24 hours.
  cloudinary: {
    connector: "cloudinary",
    docker: false,
    async up(kit) {
      const cloud = await kit.json("POST", "https://api.cloudinary.com/v1_1/provisioning/clouds", {}, { delivery_ips: "requester_ip" });
      const { cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret } = cloud.product_environments[0];
      return { connection: { cloudName, apiKey, apiSecret }, bad: { cloudName, apiKey, apiSecret: "wrong" } };
    },
    async cases(call) {
      const image = { contentBase64: PNG, publicId: "ponto", folder: "live", tags: ["a", "b"] };
      const first = await call("an image", "cloudinary/upload@1", image);
      same("the image", [first?.status, first?.format, first?.width], ["uploaded", "png", 1]);
      const again = await call("the same id", "cloudinary/upload@1", image);
      same("the second upload", [again?.status, again?.url], ["existing", first?.url]);
      const wide = await call("a transformation", "cloudinary/upload@1", { contentBase64: PNG, transformation: "c_scale,w_20" });
      same("the new width", wide?.width, 20);
      await call("not an image", "cloudinary/upload@1", { contentBase64: "b2k=", mimeType: "image/png" }, { fails: "invalid_input" });
      await call("a wrong secret", "cloudinary/upload@1", { contentBase64: PNG }, { fails: "unauthorized", on: "bad" });
    },
  },
};
