{ self }:
{
  config,
  lib,
  pkgs,
  ...
}:

let
  cfg = config.services.yutooob;
  inherit (lib)
    mkIf
    mkOption
    mkEnableOption
    mkDefault
    types
    literalExpression
    ;

  defaultPackage = self.packages.${pkgs.stdenv.hostPlatform.system}.default;

  isLoopback =
    addr:
    builtins.elem addr [
      "127.0.0.1"
      "::1"
      "localhost"
    ];

  redirectUri =
    if cfg.oidc.redirectUri != null then
      cfg.oidc.redirectUri
    else
      "${cfg.publicUrl}${cfg.basePath}api/auth/callback";

  # The SPA with index.html's <base href> set to basePath, placed under that
  # prefix so a plain `root` serves it.
  webRoot = pkgs.runCommand "yutooob-web-root" { } ''
    dir="$out${lib.removeSuffix "/" cfg.basePath}"
    mkdir -p "$dir"
    for entry in ${cfg.package}/share/yutooob/web/*; do
      ln -s "$entry" "$dir/"
    done
    rm "$dir/index.html"
    sed -e 's|<base href="/"|<base href="${cfg.basePath}"|' \
      -e 's|content="/og-image.png"|content="${cfg.basePath}og-image.png"|' \
      ${cfg.package}/share/yutooob/web/index.html > "$dir/index.html"
  '';

  # /var/lib is where systemd's StateDirectory lives; anywhere else the module
  # creates the directory itself and grants write access through the unit's
  # sandbox instead.
  stateDirManaged = lib.hasPrefix "/var/lib/" cfg.dataDir;

  sessionSecret =
    if cfg.session.secretFile != null then
      ''"$(cat "$CREDENTIALS_DIRECTORY/session_secret")"''
    else
      ''"$(cat "${cfg.dataDir}/session-secret")"'';

  generateSessionSecret = pkgs.writeShellScript "yutooob-session-secret" ''
    set -eu
    if [ ! -s "${cfg.dataDir}/session-secret" ]; then
      umask 077
      ${pkgs.openssl}/bin/openssl rand -hex 32 > "${cfg.dataDir}/session-secret"
    fi
  '';

  startScript = pkgs.writeShellScript "yutooob-start" ''
    set -eu
    # Secrets arrive as systemd credentials, so the service user never needs
    # read access to the files they were declared from.
    ${lib.optionalString (cfg.oidc.clientSecretFile != null) ''
      export OIDC_CLIENT_SECRET="$(cat "$CREDENTIALS_DIRECTORY/oidc_client_secret")"
    ''}
    export SESSION_SECRET=${sessionSecret}
    exec ${lib.getExe cfg.package}
  '';
in
{
  options.services.yutooob = {
    enable = mkEnableOption "Yutooob, a self-hosted YouTube frontend";

    package = mkOption {
      type = types.package;
      default = defaultPackage;
      defaultText = literalExpression "self.packages.\${system}.default";
      description = "Yutooob package to run.";
    };

    publicUrl = mkOption {
      type = types.str;
      default = "http://localhost";
      example = "https://yutooob.example.com";
      description = ''
        Origin the browser reaches Yutooob at, without a trailing slash. Used for
        CORS and as the default OIDC redirect target.
      '';
    };

    basePath = mkOption {
      type = types.strMatching "(/[A-Za-z0-9._~-]+)*/";
      default = "/";
      example = "/youtube/";
      description = ''
        Path prefix Yutooob is served under, with leading and trailing slash,
        for hosting below a path such as <literal>https://example.com/youtube/</literal>.
        A reverse proxy in front must pass the prefix through unchanged.
      '';
    };

    webRoot = mkOption {
      type = types.package;
      readOnly = true;
      default = webRoot;
      defaultText = literalExpression "the SPA prepared for basePath";
      description = ''
        Directory to serve with your own web server when
        <literal>web.enable</literal> is off. It holds the SPA under
        <literal>basePath</literal>, so use it as the document root.
      '';
    };

    landingUrl = mkOption {
      type = types.nullOr types.str;
      default = null;
      example = "/channel/UCuAXFkgsw1L7xaCfnd5JJOw";
      description = ''
        Page an anonymous visitor is sent to when they open <literal>/</literal>.
        An in-app path, query string included — the backend rejects absolute
        URLs so the landing redirect cannot become an open redirect. Defaults to
        the built-in popular overview.
      '';
    };

    port = mkOption {
      type = types.port;
      default = 3001;
      description = "Port the backend listens on.";
    };

    bindAddress = mkOption {
      type = types.str;
      # The module's own nginx is on this host and proxies to loopback, so
      # anything wider is exposed around it. Without that front, 0.0.0.0 is the
      # useful default (a container cannot reach a loopback listener).
      default = if cfg.web.enable then "127.0.0.1" else "0.0.0.0";
      defaultText = literalExpression "if config.services.yutooob.web.enable then \"127.0.0.1\" else \"0.0.0.0\"";
      example = "127.0.0.1";
      description = ''
        Address the backend binds to. It defaults to loopback when
        <literal>web.enable</literal> is on, because the module's nginx only needs
        loopback. With your own reverse proxy, set <literal>127.0.0.1</literal>
        yourself — otherwise the port is reachable directly and anything the proxy
        restricts is not restricted.
      '';
    };

    dataDir = mkOption {
      type = types.str;
      default = "/var/lib/yutooob";
      example = "/srv/yutooob";
      description = ''
        Absolute directory holding the SQLite database. Under <literal>/var/lib</literal>
        systemd manages it as a state directory; anywhere else the module creates
        it and gives the service write access.
      '';
    };

    oidc = {
      issuer = mkOption {
        type = types.nullOr types.str;
        default = null;
        example = "https://auth.example.com";
        description = ''
          OIDC issuer URL, normally an Authelia instance. Leave this and
          <literal>clientSecretFile</literal> unset to run without sign-in.
        '';
      };

      clientId = mkOption {
        type = types.str;
        default = "yutooob";
        description = "OIDC client id registered with the issuer.";
      };

      clientSecretFile = mkOption {
        type = types.nullOr types.str;
        default = null;
        example = "/run/secrets/yutooob-oidc-client";
        description = ''
          Absolute path to the file containing the OIDC client secret. The client
          must use <literal>client_secret_post</literal> and PKCE. A relative path
          would be copied into the world-readable Nix store, so only absolute
          paths are accepted — secret-manager paths are already absolute. Set
          together with <literal>issuer</literal> to enable sign-in.
        '';
      };

      redirectUri = mkOption {
        type = types.nullOr types.str;
        default = null;
        description = "OIDC redirect URI. Defaults to <literal>publicUrl</literal> + <literal>basePath</literal> + <literal>api/auth/callback</literal>.";
      };

      scope = mkOption {
        type = types.str;
        default = "openid profile email groups";
        description = "Scopes requested from the issuer.";
      };
    };

    session = {
      secretFile = mkOption {
        type = types.nullOr types.str;
        default = null;
        example = "/run/secrets/yutooob-session";
        description = ''
          Absolute path to the file containing the session signing secret (32+
          random bytes). When unset, one is generated in <literal>dataDir</literal>
          on first start.
        '';
      };

      ttl = mkOption {
        type = types.str;
        default = "7d";
        description = "Session lifetime, in the format understood by the backend (e.g. 7d, 12h).";
      };
    };

    rateLimit = {
      windowMs = mkOption {
        type = types.ints.positive;
        default = 60000;
        description = "Length of the rate-limit window in milliseconds.";
      };

      max = mkOption {
        type = types.ints.positive;
        default = 600;
        description = "Requests allowed per window, per client, per API group.";
      };
    };

    sponsorBlock = {
      enable = mkOption {
        type = types.bool;
        default = true;
        description = ''
          Skip sponsor segments using SponsorBlock data. The backend fetches and
          caches the segments, so the browser never talks to SponsorBlock and a
          household shares one fetch per video.
        '';
      };

      apiUrl = mkOption {
        type = types.str;
        default = "https://sponsor.ajay.app";
        description = "Base URL of a SponsorBlock-compatible API instance.";
      };

      ttlHours = mkOption {
        type = types.ints.positive;
        default = 24;
        description = "How long a cached segment list stays fresh before it is revalidated.";
      };

      staleHours = mkOption {
        type = types.ints.positive;
        default = 168;
        description = ''
          Absolute age at which a cached list is revalidated before it is served
          again. Values below <literal>ttlHours</literal> are treated as
          <literal>ttlHours</literal>.
        '';
      };
    };

    web = {
      enable = mkOption {
        type = types.bool;
        default = false;
        description = ''
          Serve the built SPA and proxy <literal>/api</literal> through nginx.
          Off by default: many hosts already run Caddy, Traefik or something else
          as their only reverse proxy, and turning nginx on unasked is a surprise.
          With this off, use <literal>webRoot</literal> as your own web server's
          document root and proxy <literal>''${basePath}api/</literal> to the
          backend.
        '';
      };

      listenAddress = mkOption {
        type = types.str;
        default = "127.0.0.1";
        example = "0.0.0.0";
        description = ''
          Address the nginx virtual host listens on. Loopback keeps the front
          private, so exposing it is an explicit choice: set
          <literal>0.0.0.0</literal> for a public vhost, usually together with
          <literal>openFirewall</literal>.
        '';
      };

      hostName = mkOption {
        type = types.str;
        default = "yutooob";
        description = "Name of the nginx virtual host to create.";
      };

      port = mkOption {
        type = types.port;
        default = 80;
        description = "Port the nginx virtual host listens on.";
      };

      enableACME = mkOption {
        type = types.bool;
        default = false;
        description = "Request a Let's Encrypt certificate for the virtual host.";
      };

      forceSSL = mkOption {
        type = types.bool;
        default = false;
        description = "Redirect plain HTTP to HTTPS on the virtual host.";
      };

      openFirewall = mkOption {
        type = types.bool;
        default = false;
        description = ''
          Open the nginx port in the firewall. Only meaningful once
          <literal>listenAddress</literal> is not loopback.
        '';
      };
    };

    trustProxy = mkOption {
      type = types.bool;
      default = cfg.web.enable;
      defaultText = literalExpression "config.services.yutooob.web.enable";
      description = ''
        Trust <literal>X-Forwarded-For</literal>, so per-client rate limits see
        the real client instead of the proxy. Enable whenever a reverse proxy
        fronts the backend — including with <literal>web.enable = false</literal>,
        where that proxy is not the module's nginx. Only enable it when the proxy
        is the only way in; otherwise a client can spoof the header.
      '';
    };

    openFirewall = mkOption {
      type = types.bool;
      default = false;
      description = ''
        Open the backend port in the firewall. Only useful with
        <literal>web.enable = false</literal> and a non-loopback
        <literal>bindAddress</literal>.
      '';
    };

    extraEnvironment = mkOption {
      type = types.attrsOf types.str;
      default = { };
      example = {
        RATE_LIMIT_MAX = "240";
        LOG_LEVEL = "debug";
      };
      description = "Extra environment variables for the backend.";
    };
  };

  config = mkIf cfg.enable {
    assertions = [
      {
        assertion = lib.hasPrefix "/" cfg.dataDir && cfg.dataDir != "/";
        message = "services.yutooob.dataDir must be an absolute directory path.";
      }
      {
        assertion = (cfg.oidc.issuer == null) == (cfg.oidc.clientSecretFile == null);
        message = "services.yutooob.oidc.issuer and oidc.clientSecretFile must be set together (or both left unset to disable sign-in).";
      }
      {
        assertion = cfg.oidc.clientSecretFile == null || lib.hasPrefix "/" cfg.oidc.clientSecretFile;
        message = "services.yutooob.oidc.clientSecretFile must be an absolute path (a relative one is copied into the Nix store).";
      }
      {
        assertion = cfg.session.secretFile == null || lib.hasPrefix "/" cfg.session.secretFile;
        message = "services.yutooob.session.secretFile must be an absolute path (a relative one is copied into the Nix store).";
      }
      {
        assertion = !lib.hasInfix "/./" cfg.basePath && !lib.hasInfix "/../" cfg.basePath;
        message = "services.yutooob.basePath must not contain . or .. segments.";
      }
      {
        assertion = cfg.publicUrl != "http://localhost";
        message = "Set services.yutooob.publicUrl to the origin the browser uses; CORS and the OIDC redirect URI derive from it.";
      }
    ];

    warnings =
      lib.optionals (cfg.web.enable && !isLoopback cfg.bindAddress) [
        "services.yutooob.bindAddress is ${cfg.bindAddress} while web.enable is on; the backend is reachable on that address around nginx. Set it to 127.0.0.1."
      ]
      ++ lib.optionals (cfg.web.enable && cfg.web.openFirewall && isLoopback cfg.web.listenAddress) [
        "services.yutooob.web.openFirewall does nothing while web.listenAddress is ${cfg.web.listenAddress}; set it to 0.0.0.0 to expose nginx."
      ]
      ++ lib.optionals (cfg.openFirewall && !cfg.web.enable && isLoopback cfg.bindAddress) [
        "services.yutooob.openFirewall does nothing while bindAddress is ${cfg.bindAddress}."
      ];

    users.groups.yutooob = { };
    users.users.yutooob = {
      isSystemUser = true;
      group = "yutooob";
      home = cfg.dataDir;
      description = "Yutooob service user";
    };

    systemd.services.yutooob = {
      description = "Yutooob backend";
      wantedBy = [ "multi-user.target" ];
      wants = [ "network-online.target" ];
      after = [ "network-online.target" ];

      environment = {
        NODE_ENV = "production";
        PORT = toString cfg.port;
        HOST = cfg.bindAddress;
        DATABASE_PATH = "${cfg.dataDir}/yutooob.db";
        # A fresh volume has no tables; migrations are idempotent.
        RUN_MIGRATIONS = "true";
        CORS_ORIGIN = cfg.publicUrl;
        BASE_PATH = cfg.basePath;
        # Rate limits key on the real client only if the proxy is believed.
        TRUST_PROXY = lib.boolToString cfg.trustProxy;
        SESSION_TTL = cfg.session.ttl;
        RATE_LIMIT_WINDOW_MS = toString cfg.rateLimit.windowMs;
        RATE_LIMIT_MAX = toString cfg.rateLimit.max;
        SPONSORBLOCK_ENABLED = lib.boolToString cfg.sponsorBlock.enable;
        SPONSORBLOCK_API_URL = cfg.sponsorBlock.apiUrl;
        SPONSORBLOCK_TTL_HOURS = toString cfg.sponsorBlock.ttlHours;
        SPONSORBLOCK_STALE_HOURS = toString cfg.sponsorBlock.staleHours;
      }
      // lib.optionalAttrs (cfg.oidc.issuer != null) {
        OIDC_ISSUER = cfg.oidc.issuer;
        OIDC_CLIENT_ID = cfg.oidc.clientId;
        OIDC_REDIRECT_URI = redirectUri;
        OIDC_SCOPE = cfg.oidc.scope;
      }
      // lib.optionalAttrs (cfg.landingUrl != null) { LANDING_URL = cfg.landingUrl; }
      // cfg.extraEnvironment;

      serviceConfig = {
        ExecStart = startScript;
        User = "yutooob";
        Group = "yutooob";
        StateDirectory = lib.mkIf stateDirManaged (baseNameOf cfg.dataDir);
        StateDirectoryMode = lib.mkIf stateDirManaged "0750";
        # ProtectSystem = strict makes everything else read-only, so a data
        # directory outside /var/lib needs to be named here.
        ReadWritePaths = lib.mkIf (!stateDirManaged) [ cfg.dataDir ];
        Restart = "on-failure";
        RestartSec = 5;

        LoadCredential =
          lib.optionals (cfg.oidc.clientSecretFile != null) [
            "oidc_client_secret:${toString cfg.oidc.clientSecretFile}"
          ]
          ++ lib.optionals (cfg.session.secretFile != null) [
            "session_secret:${toString cfg.session.secretFile}"
          ];

        # The backend only needs its database, the network and its own runtime.
        NoNewPrivileges = true;
        PrivateTmp = true;
        ProtectHome = true;
        ProtectSystem = "strict";
        ProtectKernelTunables = true;
        ProtectKernelModules = true;
        ProtectControlGroups = true;
        ProtectClock = true;
        RestrictAddressFamilies = [
          "AF_INET"
          "AF_INET6"
          "AF_UNIX"
        ];
        RestrictNamespaces = true;
        RestrictSUIDSGID = true;
        LockPersonality = true;
        SystemCallArchitectures = "native";
      }
      // lib.optionalAttrs (cfg.session.secretFile == null) {
        ExecStartPre = toString generateSessionSecret;
      };
    };

    systemd.tmpfiles.rules = lib.optionals (!stateDirManaged) [
      "d ${cfg.dataDir} 0750 yutooob yutooob -"
    ];

    services.nginx = mkIf cfg.web.enable {
      enable = mkDefault true;
      recommendedProxySettings = mkDefault true;

      virtualHosts.${cfg.web.hostName} = {
        listen = [
          {
            addr = cfg.web.listenAddress;
            port = cfg.web.port;
          }
        ];

        inherit (cfg.web) enableACME forceSSL;

        root = mkDefault cfg.webRoot;

        # Relative, so "/youtube" -> "/youtube/" keeps the scheme of a proxy in front.
        extraConfig = ''
          absolute_redirect off;
        '';

        locations."${cfg.basePath}" = {
          tryFiles = "$uri $uri/ ${cfg.basePath}index.html";
        };

        # Vite names assets by content hash, so they never change.
        locations."${cfg.basePath}assets/" = {
          extraConfig = ''
            add_header Cache-Control "public, max-age=31536000, immutable";
          '';
        };

        locations."${cfg.basePath}api/" = {
          proxyPass = "http://127.0.0.1:${toString cfg.port}";
          # Video segments come back through /api/proxy: do not let nginx
          # buffer or time out a long stream.
          extraConfig = ''
            proxy_buffering off;
            proxy_read_timeout 300s;
            proxy_send_timeout 300s;
          '';
        };
      };
    };

    networking.firewall.allowedTCPPorts =
      lib.optionals (cfg.web.enable && cfg.web.openFirewall) [ cfg.web.port ]
      ++ lib.optionals (!cfg.web.enable && cfg.openFirewall) [ cfg.port ];
  };
}
