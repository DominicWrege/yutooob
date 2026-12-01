{
  lib,
  stdenvNoCC,
  nodejs_24,
  pnpm,
  pnpmConfigHook,
  pnpmDeps,
  makeWrapper,
  # Short git SHA of the source this package is built from; embedded in the
  # SPA's playback error reports. See appCommit in flake.nix.
  commit ? "unknown",
}:

let
  version = "0.1.0";
in
stdenvNoCC.mkDerivation {
  pname = "yutooob";
  inherit version;

  src = ../.;

  nativeBuildInputs = [
    nodejs_24
    pnpm
    pnpmConfigHook
    makeWrapper
  ];

  # Some dependencies ship example scripts with shell shebangs. Patching them
  # would put bash in the runtime closure for files nothing runs.
  dontPatchShebangs = true;

  # pnpmConfigHook installs node_modules offline from this fixed-output
  # derivation, so nothing here talks to the registry. Refresh its hash
  # whenever pnpm-lock.yaml changes — see pnpmDepsHash in flake.nix.
  inherit pnpmDeps;

  # Read by the install hook: Playwright's postinstall would download browsers,
  # which a build does not need and cannot do without the network anyway.
  PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = "1";

  # `vite.config.ts` embeds this in the bundle for playback error reports.
  YUTOOOB_COMMIT = commit;

  buildPhase = ''
    runHook preBuild

    export CI=true

    pnpm --filter @yutooob/backend build
    pnpm --filter @yutooob/frontend build

    # A clean production tree for the backend alone.
    #
    # `pnpm deploy` is the usual tool and it is what the Dockerfile uses, but it
    # resolves the tree against the registry, which a sandboxed build cannot
    # reach. Installing into a scratch project that has only the manifests and
    # the lockfile gets the same result offline: `--prod` plus the filter leaves
    # 49 packages where the workspace tree has 565, and `--node-linker=hoisted`
    # puts them in one flat directory so the runtime needs nothing from
    # `.pnpm`. It is 70 MB instead of 1.1 GB.
    mkdir -p "$TMPDIR/prod/packages"
    cp package.json pnpm-lock.yaml pnpm-workspace.yaml "$TMPDIR/prod/"
    # pnpm-workspace.yaml points at pnpm patches, so the scratch project needs
    # them too or the offline install fails with ERR_PNPM_PATCH_NOT_FOUND.
    cp -a patches "$TMPDIR/prod/"
    for manifest in packages/*/package.json; do
      mkdir -p "$TMPDIR/prod/$(dirname "$manifest")"
      cp "$manifest" "$TMPDIR/prod/$manifest"
    done

    (
      cd "$TMPDIR/prod"
      pnpm --filter @yutooob/backend install \
        --prod --frozen-lockfile --offline --node-linker=hoisted --ignore-scripts
    )

    runHook postBuild
  '';

  installPhase = ''
    runHook preInstall

    mkdir -p $out/lib/yutooob/backend $out/share/yutooob/web $out/bin

    # Node resolves `import "hono"` from dist/index.js by walking up, so the
    # flat production tree sits beside the backend rather than inside it.
    cp -a "$TMPDIR/prod/node_modules" $out/lib/yutooob/node_modules
    cp -a packages/backend/dist $out/lib/yutooob/backend/dist
    cp -a packages/backend/drizzle $out/lib/yutooob/backend/drizzle
    cp -a packages/backend/package.json $out/lib/yutooob/backend/package.json
    cp -a packages/frontend/dist/. $out/share/yutooob/web/

    # pnpm's bin shims are shell scripts, and the server is started as
    # `node dist/index.js`, so keep bash out of the closure.
    find $out -type d -name .bin -prune -exec rm -rf {} +

    # The filtered install links the workspace project itself into the tree.
    # Nothing imports it at runtime and its target is not shipped.
    rm -rf $out/lib/yutooob/node_modules/@yutooob

    # YouTube's ~19 KiB response headers exceed Node's 16 KiB default; without
    # this, Innertube and BotGuard fail with "Headers Overflow Error".
    makeWrapper ${nodejs_24}/bin/node $out/bin/yutooob \
      --add-flags "--max-http-header-size=65536" \
      --add-flags $out/lib/yutooob/backend/dist/index.js

    runHook postInstall
  '';

  meta = {
    description = "Self-hosted YouTube frontend with SABR playback";
    homepage = "https://lab.home.5kw.li/foldu/yutooob";
    license = with lib.licenses; [
      unlicense
      mit
    ];
    mainProgram = "yutooob";
    platforms = lib.platforms.linux;
  };
}
