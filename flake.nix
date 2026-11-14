{
  description = "Yutooob — a self-hosted YouTube frontend";

  inputs.nixpkgs.url = "https://channels.nixos.org/nixos-unstable/nixexprs.tar.zst";

  outputs =
    { self, nixpkgs }:
    let
      systems = [
        "x86_64-linux"
        "aarch64-linux"
      ];
      forAllSystems = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system} system);
    in
    {
      packages = forAllSystems (
        pkgs: _system:
        let
          yutooob = pkgs.callPackage ./nix/package.nix { };
        in
        {
          inherit yutooob;
          default = yutooob;
        }
      );

      devShells = forAllSystems (
        pkgs: _system: {
          default = pkgs.mkShell {
            packages = [
              pkgs.nodejs_24
              pkgs.pnpm_10
              pkgs.git
            ];

            # Use the browsers from nixpkgs instead of downloading them.
            PLAYWRIGHT_BROWSERS_PATH = "${pkgs.playwright-driver.browsers}";
            PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = "1";
          };
        }
      );

      nixosModules = {
        yutooob = import ./nix/module.nix { inherit self; };
        default = self.nixosModules.yutooob;
      };

      formatter = forAllSystems (pkgs: _system: pkgs.nixfmt);

      checks = forAllSystems (
        pkgs: system: {
          package = self.packages.${system}.default;
          inherit (self.packages.${system}) yutooob;
          formatting = pkgs.runCommand "check-formatting" { nativeBuildInputs = [ pkgs.nixfmt ]; } ''
            nixfmt --check ${./flake.nix} ${./nix/package.nix} ${./nix/module.nix}
            touch $out
          '';
        }
      );
    };
}
