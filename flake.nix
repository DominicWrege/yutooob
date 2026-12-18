{
  description = "Yutooob — a self-hosted YouTube frontend";

  inputs.nixpkgs.url = "https://channels.nixos.org/nixos-unstable/nixexprs.tar.zst";

  outputs =
    { self, nixpkgs }:
    let
      lib = nixpkgs.lib;
      systems = [
        "x86_64-linux"
        "aarch64-linux"
      ];
      forAllSystems = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system} system);

      version = "0.1.0";

      # Commit embedded in the SPA's playback error reports. The flake source is
      # a git-filtered copy without `.git`, so a build cannot run `git rev-parse`;
      # take the revision from the flake itself. `dirtyShortRev` already carries
      # the `-dirty` marker, so a report never claims an unmodified commit the
      # build did not come from. Outside a git checkout both are absent and the
      # SPA reports "unknown" rather than failing the build.
      appCommit =
        if self ? dirtyShortRev then
          self.dirtyShortRev
        else if self ? shortRev then
          self.shortRev
        else
          "unknown";

      # The single hash this flake maintains. It covers pnpm-lock.yaml and every
      # package.json. Regenerate after changing any of them:
      #
      #   nix build .#yutooob 2>&1 | grep 'got:'
      #
      # then paste the sha256-… value here.
      pnpmDepsHash = "sha256-/qsfMi9UrXYEh1jUGcon1lydLfDkxn5+opBoWIY57/g=";

      # The dependency tree, fetched once and shared by the package, every check
      # and the CI test tree, so nothing installs twice.
      mkPnpmDeps =
        pkgs:
        pkgs.fetchPnpmDeps {
          pname = "yutooob";
          inherit version;
          src = self;
          pnpm = pkgs.pnpm;
          # pnpm 10 and newer use store format 5.
          fetcherVersion = 5;
          hash = pnpmDepsHash;
        };

      # Android builds need the unfree Google SDK and its license flag. Keep
      # this separate from the default package set so the rest of the flake
      # stays unfree-free.
      mkAndroid =
        system:
        let
          androidPkgs = import nixpkgs {
            inherit system;
            config = {
              allowUnfree = true;
              android_sdk.accept_license = true;
            };
          };

          composition = androidPkgs.androidenv.composeAndroidPackages {
            platformVersions = [ "35" ];
            buildToolsVersions = [ "35.0.0" ];
            includeEmulator = false;
            includeSystemImages = false;
            includeNDK = false;
            includeCmake = false;
            includeSources = false;
            extraLicenses = [ ];
          };

          androidSdk = composition.androidsdk;

          android = androidPkgs.callPackage ./nix/android.nix {
            inherit version androidSdk;
            pnpmDeps = mkPnpmDeps androidPkgs;
            commit = appCommit;
          };
        in
        {
          inherit androidPkgs androidSdk android;
          platformTools = composition.platform-tools;
        };
    in
    {
      packages = forAllSystems (
        pkgs: system:
        let
          pnpmDeps = mkPnpmDeps pkgs;

          yutooob = pkgs.callPackage ./nix/package.nix {
            inherit pnpmDeps;
            commit = appCommit;
          };

          images = import ./nix/images.nix {
            inherit pkgs version;
            inherit yutooob;
            commit = appCommit;
          };

          # The working tree with node_modules installed, for the browser suite.
          #
          # That suite talks to YouTube, so it cannot run inside a sandboxed
          # build — those have no network. CI copies this over the checkout and
          # runs `pnpm test` there, which keeps the dependency tree and the
          # toolchain in the store while the network stays on the runner.
          e2e-tree = pkgs.stdenvNoCC.mkDerivation {
            pname = "yutooob-e2e-tree";
            inherit version pnpmDeps;

            src = self;

            nativeBuildInputs = [
              pkgs.nodejs_24
              pkgs.pnpm
              pkgs.pnpmConfigHook
            ];

            PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = "1";

            buildPhase = ''
              runHook preBuild
              runHook postBuild
            '';

            # Nothing here is meant to be installed as a package: it is a
            # transfer artifact for `cp -a`. Fixup would spend minutes patching
            # shebangs inside node_modules for no benefit.
            dontFixup = true;

            installPhase = ''
              runHook preInstall
              mkdir -p $out
              cp -a . $out/source
              runHook postInstall
            '';
          };
        in
        {
          inherit yutooob e2e-tree;
          docker-backend = images.backend;
          docker-web = images.web;
          default = yutooob;
        }
        // lib.optionalAttrs (system == "x86_64-linux") {
          android-apk = (mkAndroid system).android.androidApk;
        }
      );

      # The offline gate. `nix flake check` runs all of it against one
      # dependency tree, so a runner needs nothing but nix.
      checks = forAllSystems (
        pkgs: system:
        let
          pnpmDeps = mkPnpmDeps pkgs;

          common = {
            inherit version pnpmDeps;
            src = self;
            YUTOOOB_COMMIT = appCommit;
            nativeBuildInputs = [
              pkgs.nodejs_24
              pkgs.pnpm
              pkgs.pnpmConfigHook
            ];
            PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = "1";
          };

          mkCheck =
            name: command:
            pkgs.stdenvNoCC.mkDerivation (
              common
              // {
                inherit name;
                pname = name;

                buildPhase = ''
                  runHook preBuild

                  # pnpmConfigHook already installed node_modules from pnpmDeps,
                  # so nothing below reaches the network.
                  export HOME=$TMPDIR
                  export CI=true

                  ${command}

                  runHook postBuild
                '';

                installPhase = ''
                  runHook preInstall
                  mkdir -p $out
                  echo "${name} passed" > $out/result
                  runHook postInstall
                '';
              }
            );
        in
        {
          # Building the package is a check in its own right: it runs `tsc`,
          # builds the SPA, and proves the production dependency tree installs.
          package = self.packages.${system}.default;

          typecheck = mkCheck "yutooob-typecheck" "pnpm typecheck";
          lint = mkCheck "yutooob-lint" "pnpm lint";
          # The build also proves the bundle carries its third-party notices:
          # MIT and Apache-2.0 require them to travel with a distribution, and a
          # static SPA cannot get them from unshipped node_modules.
          build = mkCheck "yutooob-build" ''
            pnpm build
            grep -q "third-party software notices" packages/frontend/dist/licenses.txt
            grep -q "^shaka-player " packages/frontend/dist/licenses.txt
            grep -q "Apache License" packages/frontend/dist/licenses.txt
            grep -q "modified copy" packages/frontend/dist/licenses.txt
          '';
          format = mkCheck "yutooob-format" "pnpm format:check";

          formatting = pkgs.runCommand "check-formatting" { nativeBuildInputs = [ pkgs.nixfmt ]; } ''
            nixfmt --check ${./flake.nix} ${./nix/package.nix} ${./nix/module.nix} ${./nix/images.nix} ${./nix/android.nix}
            touch $out
          '';
        }
      );

      devShells = forAllSystems (
        pkgs: system:
        {
          default = pkgs.mkShell {
            packages = [
              pkgs.nodejs_24
              pkgs.bun
              pkgs.pnpm
              pkgs.just
              pkgs.git

              # The browser the suite drives. Playwright's own download does not
              # run on NixOS — the bundled builds expect an FHS layout.
              pkgs.chromium

              # Chromium aborts in Skia without a fontconfig configuration, and
              # there is none outside an FHS system.
              pkgs.fontconfig
              pkgs.dejavu_fonts

              # Tauri desktop shell: Rust and the Linux webview/toolkit.
              pkgs.rustc
              pkgs.cargo
              pkgs.pkg-config
              pkgs.webkitgtk_4_1
              pkgs.gtk3
              pkgs.libsoup_3
              pkgs.librsvg
              pkgs.openssl
              pkgs.libayatana-appindicator
              pkgs.xdotool
              pkgs.patchelf
              # Tauri's npm CLI links against liblzma.
              pkgs.xz
            ];

            env.CHROMIUM_PATH = pkgs.lib.getExe pkgs.chromium;
            env.FONTCONFIG_FILE = pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; };
            env.LD_LIBRARY_PATH = pkgs.lib.makeLibraryPath [ pkgs.xz ];

            env.PLAYWRIGHT_BROWSERS_PATH = "${pkgs.playwright-driver.browsers}";
            env.PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = "1";
          };
        }
        // lib.optionalAttrs (system == "x86_64-linux") {
          android =
            let
              a = mkAndroid system;
            in
            a.androidPkgs.mkShell {
              name = "yutooob-android";
              packages = [
                a.androidPkgs.bun
                a.androidPkgs.nodejs_24
                a.androidPkgs.pnpm
                a.androidPkgs.just
                a.androidPkgs.git
                a.androidPkgs.jdk21
                a.androidSdk
                a.platformTools
                a.androidPkgs.zip
                a.androidPkgs.unzip
              ];
              env.ANDROID_HOME = "${a.androidSdk}/libexec/android-sdk";
              env.JAVA_HOME = "${a.androidPkgs.jdk21}";
              env.BUN_ANDROID_ARM64 = "${a.android.bunAndroidArm64}/bun";
              env.BUN_ANDROID_X64 = "${a.android.bunAndroidX64}/bun";
              env.PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = "1";
            };
        }
      );

      nixosModules = {
        yutooob = import ./nix/module.nix { inherit self; };
        default = self.nixosModules.yutooob;
      };

      formatter = forAllSystems (pkgs: _system: pkgs.nixfmt);
    };
}
