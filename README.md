# Yutooob

Another YouTube frontend powered by [YouTube.js](https://github.com/LuanRT/YouTube.js).

![Yutooob in dark mode](docs/screenshot-dark.png)

```bash
pnpm install
pnpm dev
```

The backend runs on Bun (1.4+); pnpm remains the package manager.

See [DESIGN.md](docs/DESIGN.md) for architecture and deployment details.

## Desktop

Prebuilt desktop apps are available from
[GitHub Releases](https://github.com/foldu/yutooob/releases/latest) as a Linux
AppImage, a Windows NSIS installer, and a macOS DMG for Apple Silicon or Intel.
Older builds are on the [releases page](https://github.com/foldu/yutooob/releases).

Each installation is its own self-contained, single-user Yutooob instance: it
runs the backend locally, keeps a SQLite database in the app data directory, and
uses one fixed local user, so no server, OIDC provider, or sign-in is needed.
Release builds check GitHub Releases at startup and offer to install a newer
version; the app restarts into the update after installing it.

The desktop app is a Tauri shell around the existing app. It starts the Bun
backend as a sidecar on a random loopback port and loads the SPA from that
backend, so no server is required and the existing API/player code is unchanged.

```bash
pnpm desktop:dev
pnpm desktop:build
```

Release builds use `pnpm desktop:build:release`, which additionally creates the
signed updater artifacts and requires `TAURI_SIGNING_PRIVATE_KEY` to be set.

The build stages a Bun sidecar, the production backend tree, and the SPA under
`packages/desktop/src-tauri/` first. On NixOS, `nix develop` provides Rust and
the WebKitGTK/GTK build dependencies. The staging script uses the host's Rust
target and Bun binary, so build each OS/architecture on that platform. The Linux
target is an AppImage, the Windows target is an NSIS `.exe` installer, and the
macOS targets are DMGs for Apple Silicon and Intel plus `.app.tar.gz` updater
bundles. The macOS builds are ad-hoc signed, so the first launch needs approval
under System Settings → Privacy & Security; they are not notarized. Pushing a
`v*` tag builds all of them on GitHub Actions and publishes them to the GitHub
release. From the dev shell, cut a release from a clean `master` checkout:

```bash
just release major
just release minor
just release patch
```

The task bumps the desktop version, commits it, tags it, and pushes the commit
and tag to `origin`; `origin` auto-pushes to GitHub, where the tag starts the
release workflow. It asks for confirmation first and requires a clean `master`
branch. The update artifacts are signed with the Tauri updater key in the
`TAURI_SIGNING_PRIVATE_KEY` GitHub Actions secret (plus
`TAURI_SIGNING_PRIVATE_KEY_PASSWORD` when the key is encrypted). The workflow
uploads the installer `.sig` files and a `latest.json` manifest for the startup
update check.

## NixOS

Add the flake input and `yutooob.nixosModules.default`, then configure the
service:

### Without OIDC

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

### With OIDC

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

### Below a path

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

## Docker

Set `BASE_PATH` in `.env` to serve below a path; both containers read it:

```sh
PUBLIC_ORIGIN=https://example.com
BASE_PATH=/youtube/
OIDC_REDIRECT_URI=https://example.com/youtube/api/auth/callback
```

A reverse proxy in front (IIS, Caddy, nginx, …) forwards `/youtube/` to the
web container with the path unchanged.

## License

Dual-licensed under the [Unlicense](UNLICENSE) or [MIT License](LICENSE-MIT).
