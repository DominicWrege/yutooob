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

  nginxConfig = pkgs.writeText "yutooob-nginx.conf" ''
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

  # Keep the config in the image closure explicitly: the store path inside
  # `config.Cmd` is serialised as JSON without its Nix string context.
  nginxRoot = pkgs.runCommand "yutooob-nginx-root" { } ''
    mkdir -p $out/etc/nginx
    ln -s ${nginxConfig} $out/etc/nginx/nginx.conf
  '';

  # The SPA is static output: copying it keeps the backend runtime out of the
  # web image's closure.
  spa = pkgs.runCommand "yutooob-spa" { } ''
    mkdir -p $out
    cp -a ${yutooob}/share/yutooob/web/. $out/
  '';

  webRoot = pkgs.runCommand "yutooob-web-root" { } ''
    mkdir -p $out/usr/share/nginx
    ln -s ${spa} $out/usr/share/nginx/html
  '';

  web = pkgs.dockerTools.buildLayeredImage {
    name = "yutooob-web";
    tag = "latest";
    contents = [
      pkgs.nginx
      pkgs.dockerTools.fakeNss
      nginxRoot
      webRoot
    ];
    extraCommands = ''
      mkdir -p \
        tmp/client_body tmp/proxy tmp/fastcgi tmp/uwsgi tmp/scgi \
        var/log/nginx
    '';
    config = {
      Cmd = [
        "${pkgs.nginx}/bin/nginx"
        "-c"
        "/etc/nginx/nginx.conf"
      ];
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
