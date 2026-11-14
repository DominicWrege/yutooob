{
  lib,
  stdenvNoCC,
  nodejs_24,
  pnpm_10,
  cacert,
  makeWrapper,
}:

let
  version = "0.1.0";
  src = ../.;

  # Dependency installation and the production-build steps run in a
  # fixed-output derivation, because both need the network: pnpm talks to the
  # registry, and `pnpm deploy` resolves a pruned dependency tree.
  #
  # The output holds a self-contained backend (its node_modules symlinks stay
  # inside the tree) plus the built SPA, so the runtime derivation below needs
  # no pnpm at all.
  build = stdenvNoCC.mkDerivation {
    pname = "yutooob-build";
    inherit version src;

    nativeBuildInputs = [
      nodejs_24
      pnpm_10
      cacert
    ];

    # An intermediate dependency tree: skip fixup so nix does not rewrite
    # shebangs inside node_modules to store paths, which a fixed-output
    # derivation may not reference.
    dontFixup = true;

    outputHashMode = "recursive";
    outputHashAlgo = "sha256";
    outputHash = "sha256-dsQCbMEfY8B8cXR2orR7utjvO1juwkaHXhMWWyqZk7g=";

    buildPhase = ''
      runHook preBuild

      export HOME="$TMPDIR"
      export CI=true
      # The sandbox has no system trust store; point node at nixpkgs'.
      export NODE_EXTRA_CA_CERTS="${cacert}/etc/ssl/certs/ca-bundle.crt"
      export SSL_CERT_FILE="${cacert}/etc/ssl/certs/ca-bundle.crt"
      # Playwright's browsers are not needed to build the app.
      export PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1

      pnpm install --frozen-lockfile
      pnpm --filter @yutooob/backend build
      pnpm --filter @yutooob/frontend build

      # A pruned, self-contained copy of the backend.
      pnpm --filter @yutooob/backend deploy --prod --legacy "$TMPDIR/deploy"

      runHook postBuild
    '';

    installPhase = ''
      runHook preInstall

      mkdir -p $out
      cp -a "$TMPDIR/deploy" $out/backend
      cp -a packages/frontend/dist $out/web

      # `pnpm deploy` leaves a link to the workspace package it copied from;
      # that path does not exist in the output and is not needed at runtime.
      rm -rf $out/backend/node_modules/.pnpm/node_modules/@yutooob

      # Sources and dev-only files are not needed at runtime; the compiled
      # migrations under drizzle/ are.
      rm -rf \
        $out/backend/src \
        $out/backend/data \
        $out/backend/tsconfig.json \
        $out/backend/drizzle.config.ts

      # Install-state files record absolute build paths, which would make the
      # output hash machine-dependent.
      find $out -name .modules.yaml -delete
      find $out -name '.pnpm-workspace-state*.json' -delete

      # pnpm patches shebangs in bin shims to absolute store paths. A
      # fixed-output derivation must not reference the store, and the backend is
      # started as `node dist/index.js`, so the shims are dropped and any
      # remaining text shebang points at /usr/bin/env instead.
      find $out -type d -name .bin -prune -exec rm -rf {} +
      while IFS= read -r file; do
        sed -i -E 's#/nix/store/[^/]+/bin/(bash|sh|node)#/usr/bin/env \1#g' "$file"
      done < <(grep -rlI '/nix/store' $out || true)

      runHook postInstall
    '';
  };
in
stdenvNoCC.mkDerivation {
  pname = "yutooob";
  inherit version;

  dontUnpack = true;

  nativeBuildInputs = [ makeWrapper ];

  installPhase = ''
    runHook preInstall

    mkdir -p $out/lib/yutooob $out/share/yutooob/web $out/bin

    cp -a ${build}/backend $out/lib/yutooob/backend
    cp -a ${build}/web/. $out/share/yutooob/web/

    makeWrapper ${nodejs_24}/bin/node $out/bin/yutooob \
      --add-flags $out/lib/yutooob/backend/dist/index.js

    runHook postInstall
  '';

  meta = {
    description = "Self-hosted YouTube frontend with SABR playback";
    homepage = "https://github.com/koenvanvliet/yutooob";
    license = lib.licenses.mit;
    mainProgram = "yutooob";
    platforms = lib.platforms.linux;
  };
}
