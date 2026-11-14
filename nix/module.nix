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

  redirectUri =
    if cfg.oidc.redirectUri != null then cfg.oidc.redirectUri else "${cfg.publicUrl}/api/auth/callback";

  startScript = pkgs.writeShellScript "yutooob-start" ''
    set -eu
    # Secrets arrive as systemd credentials, so the service user never needs
    # read access to the files they were declared from.
    export OIDC_CLIENT_SECRET="$(cat "$CREDENTIALS_DIRECTORY/oidc_client_secret")"
    export SESSION_SECRET="$(cat "$CREDENTIALS_DIRECTORY/session_secret")"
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

    port = mkOption {
      type = types.port;
      default = 3001;
      description = "Port the backend listens on (loopback only is enough behind nginx).";
    };

    dataDir = mkOption {
      type = types.str;
      default = "/var/lib/yutooob";
      description = ''
        Directory holding the SQLite database. It must live under /var/lib so
        systemd can manage it as a state directory.
      '';
    };

    oidc = {
      issuer = mkOption {
        type = types.str;
        example = "https://auth.example.com";
        description = "OIDC issuer URL, normally an Authelia instance.";
      };

      clientId = mkOption {
        type = types.str;
        default = "yutooob";
        description = "OIDC client id registered with the issuer.";
      };

      clientSecretFile = mkOption {
        type = types.path;
        description = ''
          File containing the OIDC client secret. The client must use
          <literal>client_secret_post</literal> and PKCE.
        '';
      };

      redirectUri = mkOption {
        type = types.nullOr types.str;
        default = null;
        description = "OIDC redirect URI. Defaults to <literal>publicUrl</literal> + <literal>/api/auth/callback</literal>.";
      };

      scope = mkOption {
        type = types.str;
        default = "openid profile email groups";
        description = "Scopes requested from the issuer.";
      };
    };

    session = {
      secretFile = mkOption {
        type = types.path;
        description = "File containing the session signing secret (32+ random bytes).";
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
        default = 120;
        description = "Requests allowed per window, per client, per API group.";
      };
    };

    web = {
      enable = mkOption {
        type = types.bool;
        default = true;
        description = ''
          Serve the built SPA and proxy <literal>/api</literal> through nginx.
          Disable when another web server already fronts the backend.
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
        description = "Open the nginx port in the firewall.";
      };
    };

    openFirewall = mkOption {
      type = types.bool;
      default = false;
      description = "Open the backend port. Only useful with <literal>web.enable = false</literal>.";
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
        assertion = lib.hasPrefix "/var/lib/" cfg.dataDir;
        message = "services.yutooob.dataDir must be under /var/lib so systemd can create it as a state directory.";
      }
      {
        assertion = !(cfg.web.enable && cfg.publicUrl == "http://localhost");
        message = "Set services.yutooob.publicUrl to the origin the browser uses; the OIDC redirect URI derives from it.";
      }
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
        DATABASE_PATH = "${cfg.dataDir}/yutooob.db";
        # A fresh volume has no tables; migrations are idempotent.
        RUN_MIGRATIONS = "true";
        CORS_ORIGIN = cfg.publicUrl;
        # nginx forwards X-Forwarded-For, so rate limits see real clients.
        TRUST_PROXY = lib.boolToString cfg.web.enable;
        OIDC_ISSUER = cfg.oidc.issuer;
        OIDC_CLIENT_ID = cfg.oidc.clientId;
        OIDC_REDIRECT_URI = redirectUri;
        OIDC_SCOPE = cfg.oidc.scope;
        SESSION_TTL = cfg.session.ttl;
        RATE_LIMIT_WINDOW_MS = toString cfg.rateLimit.windowMs;
        RATE_LIMIT_MAX = toString cfg.rateLimit.max;
      }
      // cfg.extraEnvironment;

      serviceConfig = {
        ExecStart = startScript;
        User = "yutooob";
        Group = "yutooob";
        StateDirectory = baseNameOf cfg.dataDir;
        StateDirectoryMode = "0750";
        Restart = "on-failure";
        RestartSec = 5;

        LoadCredential = [
          "oidc_client_secret:${toString cfg.oidc.clientSecretFile}"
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
      };
    };

    services.nginx = mkIf cfg.web.enable {
      enable = mkDefault true;
      recommendedProxySettings = mkDefault true;

      virtualHosts.${cfg.web.hostName} = {
        listen = [
          {
            addr = "0.0.0.0";
            port = cfg.web.port;
          }
        ];

        inherit (cfg.web) enableACME forceSSL;

        root = mkDefault "${cfg.package}/share/yutooob/web";

        locations."/" = {
          tryFiles = "$uri $uri/ /index.html";
        };

        # Vite names assets by content hash, so they never change.
        locations."/assets/" = {
          extraConfig = ''
            add_header Cache-Control "public, max-age=31536000, immutable";
          '';
        };

        locations."/api/" = {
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
