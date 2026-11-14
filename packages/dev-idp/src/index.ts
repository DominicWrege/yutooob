import { createServer } from "node:http";
import { Provider } from "oidc-provider";

/**
 * Minimal OIDC provider for local development and tests.
 *
 * Yutooob talks to it through the same discovery-driven code path it uses for
 * Authelia; only OIDC_ISSUER / client credentials differ. Fixture users are
 * listed below and any password is accepted (this is a test double, never
 * deploy it).
 */

const PORT = Number(process.env.DEV_IDP_PORT ?? "9091");
const ISSUER = process.env.DEV_IDP_ISSUER ?? `http://localhost:${PORT}`;
const CLIENT_ID = process.env.DEV_IDP_CLIENT_ID ?? "yutooob-dev";
const CLIENT_SECRET = process.env.DEV_IDP_CLIENT_SECRET ?? "dev-secret";
const REDIRECT_URI = process.env.DEV_IDP_REDIRECT_URI ?? "http://localhost:5173/api/auth/callback";

interface FixtureUser {
  sub: string;
  preferred_username: string;
  name: string;
  email: string;
  groups: string[];
}

const users: Record<string, FixtureUser> = {
  alice: {
    sub: "alice",
    preferred_username: "alice",
    name: "Alice Anderson",
    email: "alice@example.test",
    groups: ["yutooob", "admins"],
  },
  bob: {
    sub: "bob",
    preferred_username: "bob",
    name: "Bob Brown",
    email: "bob@example.test",
    groups: ["yutooob"],
  },
};

const provider = new Provider(ISSUER, {
  clients: [
    {
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      redirect_uris: [REDIRECT_URI],
      grant_types: ["authorization_code"],
      response_types: ["code"],
      token_endpoint_auth_method: "client_secret_post",
      scope: "openid profile email groups",
    },
  ],
  scopes: ["openid", "profile", "email", "groups"],
  claims: {
    openid: ["sub"],
    profile: ["name", "preferred_username"],
    email: ["email"],
    groups: ["groups"],
  },
  pkce: { required: () => true },
  cookies: { keys: ["yutooob-dev-idp-cookie-keys"] },
  // The built-in dev interaction renders a plain login form; the value typed
  // into "login" is the fixture user id.
  features: { devInteractions: { enabled: true } },
  async findAccount(_ctx, id) {
    const user = users[id];
    if (!user) return undefined;
    return {
      accountId: id,
      async claims() {
        return { ...user };
      },
    };
  },
});

provider.on("server_error", (err) => console.error("[dev-idp] server_error", err));
provider.on("authorization.error", (_ctx, err) =>
  console.error("[dev-idp] authorization.error", err),
);
provider.on("grant.error", (_ctx, err) => console.error("[dev-idp] grant.error", err));

const server = createServer(provider.callback());

server.listen(PORT, () => {
  console.log(`[dev-idp] issuer:      ${ISSUER}`);
  console.log(`[dev-idp] client_id:   ${CLIENT_ID}`);
  console.log(`[dev-idp] redirect:    ${REDIRECT_URI}`);
  console.log(`[dev-idp] users:       ${Object.keys(users).join(", ")} (any password)`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
