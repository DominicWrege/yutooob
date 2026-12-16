# Yutooob

Another YouTube frontend powered by [YouTube.js](https://github.com/LuanRT/YouTube.js).

![Yutooob in dark mode](docs/screenshot-dark.png)

```bash
pnpm install
pnpm dev
```

The backend runs on Bun (1.4+); pnpm remains the package manager.

See [DESIGN.md](docs/DESIGN.md) for architecture and deployment details.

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

## License

Dual-licensed under the [Unlicense](UNLICENSE) or [MIT License](LICENSE-MIT).
