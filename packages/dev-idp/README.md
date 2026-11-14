# @yutooob/dev-idp

Local OIDC provider for developing and testing Yutooob's sign-in without
Authelia. It uses [`oidc-provider`](https://github.com/panva/node-oidc-provider)
and accepts the same authorization code + PKCE flow the backend implements, so
only `OIDC_ISSUER` and the client credentials differ from production.

```bash
pnpm dev:idp        # http://localhost:9091
```

| Setting | Default | Env override |
|---|---|---|
| Issuer / port | `http://localhost:9091` | `DEV_IDP_ISSUER`, `DEV_IDP_PORT` |
| Client id | `yutooob-dev` | `DEV_IDP_CLIENT_ID` |
| Client secret | `dev-secret` | `DEV_IDP_CLIENT_SECRET` |
| Redirect URI | `http://localhost:5173/api/auth/callback` | `DEV_IDP_REDIRECT_URI` |

Point the backend at it:

```bash
OIDC_ISSUER=http://localhost:9091 \
OIDC_CLIENT_ID=yutooob-dev \
OIDC_CLIENT_SECRET=dev-secret \
OIDC_REDIRECT_URI=http://localhost:5173/api/auth/callback \
SESSION_SECRET=dev-session-secret \
pnpm dev
```

Fixture users (the login form asks for a user id and any password):

| User | Groups |
|---|---|
| `alice` | `yutooob`, `admins` |
| `bob` | `yutooob` |

This is a test double: it signs with generated development keys, accepts any
password and must never be exposed beyond localhost.
