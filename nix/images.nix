{
  pkgs,
  yutooob,
  version,
  commit ? "unknown",
}:

let
  labels = component: {
    "org.opencontainers.image.title" = "Yutooob ${component}";
    "org.opencontainers.image.description" = "Self-hosted YouTube frontend with SABR playback";
    "org.opencontainers.image.source" = "https://github.com/foldu/yutooob";
    "org.opencontainers.image.version" = version;
    "org.opencontainers.image.revision" = commit;
    "org.opencontainers.image.licenses" = "Unlicense OR MIT";
  };

  caBundle = "${pkgs.cacert}/etc/ssl/certs/ca-bundle.crt";

  backend = pkgs.dockerTools.buildLayeredImage {
    name = "yutooob-backend";
    tag = "latest";
    contents = [
      pkgs.cacert
      pkgs.dockerTools.fakeNss
      yutooob
    ];
    extraCommands = ''
      mkdir -p data tmp var/tmp
    '';
    config = {
      Entrypoint = [ "${yutooob}/bin/yutooob" ];
      Env = [
        "NODE_ENV=production"
        "RUN_MIGRATIONS=true"
        "HOST=0.0.0.0"
        "PORT=3001"
        "DATABASE_PATH=/data/yutooob.db"
        "SSL_CERT_FILE=${caBundle}"
        "NIX_SSL_CERT_FILE=${caBundle}"
      ];
      ExposedPorts = {
        "3001/tcp" = { };
      };
      WorkingDir = "/data";
      Volumes = {
        "/data" = { };
      };
      Labels = labels "backend";
    };
  };

  nginxConfigTemplate = pkgs.writeText "yutooob-nginx.conf" ''
    # fakeNss has no "nogroup", nginx's built-in default for workers.
    user nobody nobody;
    worker_processes auto;
    pid /tmp/nginx.pid;
    error_log stderr notice;
    daemon off;

    events {
      worker_connections 1024;
    }

    http {
      include ${pkgs.nginx}/conf/mime.types;
      default_type application/octet-stream;
      access_log /dev/stdout;

      client_body_temp_path /tmp/client_body;
      proxy_temp_path /tmp/proxy;
      fastcgi_temp_path /tmp/fastcgi;
      uwsgi_temp_path /tmp/uwsgi;
      scgi_temp_path /tmp/scgi;

      ${builtins.readFile ../deploy/nginx.conf}
    }
  '';

  # The SPA is static output: copying it keeps the backend runtime out of the
  # web image's closure.
  spa = pkgs.runCommand "yutooob-spa" { } ''
    mkdir -p $out
    cp -a ${yutooob}/share/yutooob/web/. $out/
  '';

  # BASE_PATH is only known when the container starts, so the served tree and
  # the nginx config are written to /tmp then.
  webStart = pkgs.writeShellApplication {
    name = "yutooob-web-start";
    runtimeInputs = [
      pkgs.coreutils
      pkgs.gnused
      pkgs.nginx
    ];
    text = ''
      base="''${BASE_PATH:-/}"
      base="/''${base#/}"
      base="''${base%/}/"
      if [[ ! "$base" =~ ^(/[A-Za-z0-9._~-]+)*/$ ]] || [[ "$base" == */./* || "$base" == */../* ]]; then
        echo "BASE_PATH \"''${BASE_PATH}\" is not a path such as /youtube/" >&2
        exit 1
      fi

      html="/tmp/html''${base%/}"
      rm -rf /tmp/html
      mkdir -p "$html"
      for entry in ${spa}/*; do
        ln -s "$entry" "$html/"
      done
      rm "$html/index.html"
      sed -e "s|<base href=\"/\"|<base href=\"$base\"|" \
        -e "s|content=\"/og-image.png\"|content=\"''${base}og-image.png\"|" \
        ${spa}/index.html > "$html/index.html"
      sed "s|@BASE_PATH@|$base|g" ${nginxConfigTemplate} > /tmp/nginx.conf

      exec nginx -c /tmp/nginx.conf
    '';
  };

  web = pkgs.dockerTools.buildLayeredImage {
    name = "yutooob-web";
    tag = "latest";
    contents = [
      pkgs.dockerTools.fakeNss
      # In contents, not only in Entrypoint: a store path in the image config
      # is serialised as JSON without its Nix string context.
      webStart
    ];
    extraCommands = ''
      mkdir -p \
        tmp/client_body tmp/proxy tmp/fastcgi tmp/uwsgi tmp/scgi \
        var/log/nginx
    '';
    config = {
      Entrypoint = [ "/bin/yutooob-web-start" ];
      Env = [ "BASE_PATH=/" ];
      ExposedPorts = {
        "80/tcp" = { };
      };
      Labels = labels "web";
    };
  };
in
{
  inherit backend web;
}
