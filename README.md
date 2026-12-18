# Yutooob

Another YouTube frontend powered by [YouTube.js](https://github.com/LuanRT/YouTube.js).
Supports a server deployment, a desktop app, and an Android app.
You can try out the desktop version first, the server
one is basically the same with optional multiple accounts
using OIDC.

![Yutooob in dark mode](docs/screenshot-dark.png)

See [DESIGN.md](docs/DESIGN.md) for architecture.

## Desktop

Download the latest Linux AppImage, Windows installer, or macOS DMG (Apple
Silicon) from [GitHub Releases](https://github.com/foldu/yutooob/releases/latest).
Each app is self-contained, keeps its data locally, and offers updates at
startup. The macOS build is not notarized; allow it under System Settings →
Privacy & Security on first launch.

## Android

The Android app is the local counterpart to the desktop build: it runs the
backend and SPA on the device, with no sign-in or server required. To use a
self-hosted instance on Android, open it in Chrome and install it as a PWA.

Build the APK with Nix:

```sh
nix build .#android-apk
# result/yutooob-android.apk
```

Or from the Android dev shell:

```sh
nix develop .#android -c just android-build
adb install -r packages/android/build/yutooob-android.apk
```

The APK supports Android 9+ (API 28) on `arm64-v8a` and `x86_64`, bundles the
Bun runtime, and stores its database in the app's private files directory.
Builds are debug-signed, so the APK is meant for sideloading.

## Server deployment

### NixOS

Add the flake input and `yutooob.nixosModules.default`, then configure the
service:

#### Without OIDC

Anonymous browsing and playback only:

```nix
services.yutooob = {
  enable = true;
  publicUrl = "https://yutooob.example.com";
  web = {
    enable = true;
    hostName = "yutooob.example.com";
    listenAddress = "0.0.0.0";
    enableACME = true;
    forceSSL = true;
    openFirewall = true;
  };
};
```

The session secret is generated on first start when `session.secretFile` is not
set.

#### With OIDC

```nix
services.yutooob = {
  enable = true;
  publicUrl = "https://yutooob.example.com";
  oidc = {
    issuer = "https://auth.example.com";
    clientSecretFile = "/run/secrets/yutooob-oidc-client";
  };
  web = {
    enable = true;
    hostName = "yutooob.example.com";
    listenAddress = "0.0.0.0";
    enableACME = true;
    forceSSL = true;
    openFirewall = true;
  };
};
```

Register `https://yutooob.example.com/api/auth/callback` as the redirect URI on
the OIDC client.

#### Below a path

To serve at `https://example.com/youtube/` instead of the root, set
`basePath`. The redirect URI then becomes
`https://example.com/youtube/api/auth/callback`.

```nix
services.yutooob = {
  enable = true;
  publicUrl = "https://example.com";
  basePath = "/youtube/";
  web.enable = true;
};
```

With your own web server instead of `web.enable`, serve
`config.services.yutooob.webRoot` as the document root and proxy
`/youtube/api/` to the backend without stripping the prefix.

### Docker

Published images are available from GitHub Container Registry:

- `ghcr.io/foldu/yutooob-backend:latest`
- `ghcr.io/foldu/yutooob-web:latest`

Copy `docker.env.example` to `.env`, set `PUBLIC_ORIGIN`, the OIDC settings, and
`SESSION_SECRET`, then start the stack:

```sh
cp docker.env.example .env
docker compose -f docker-compose.ghcr.yml up -d
```

`docker-compose.ghcr.yml` uses the `latest` images by default and includes a
test Dex OIDC provider; sign in with `admin@example.com` / `password`. Change
the credentials in `deploy/dex.yaml` and the client secret in `.env` before
exposing it publicly.

Set `BASE_PATH` in `.env` to serve below a path; the reverse proxy must forward
the prefix unchanged.

## Development

Uses bun as the runtime and pnpm as the package manager.
Bun reduces memory usage by four times(!) btw, which is crazy.

```bash
pnpm install
pnpm dev
```

## License

Dual-licensed under the [Unlicense](UNLICENSE) or [MIT License](LICENSE-MIT).
