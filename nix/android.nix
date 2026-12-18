{
  lib,
  stdenvNoCC,
  runCommand,
  fetchurl,
  unzip,
  zip,
  jdk21,
  bun,
  nodejs_24,
  pnpm,
  pnpmConfigHook,
  pnpmDeps,
  androidSdk,
  version,
  commit ? "unknown",
}:

let
  bunVersion = "1.4.4";

  bunArchive =
    asset: hash:
    fetchurl {
      name = "${asset}-${bunVersion}.zip";
      url = "https://github.com/oven-sh/bun/releases/download/bun-v${bunVersion}/${asset}.zip";
      inherit hash;
    };

  bunAndroid =
    variant: hash:
    runCommand "bun-android-${variant}-${bunVersion}" { nativeBuildInputs = [ unzip ]; } ''
      unzip -q ${bunArchive "bun-linux-${variant}-android" hash} -d $TMPDIR/unpack
      install -Dm755 $TMPDIR/unpack/bun-linux-${variant}-android/bun $out/bun
    '';

  bunAndroidArm64 = bunAndroid "aarch64" "sha256-1y5Cxg6JXMvBYUS7Hg4K1+44SEHDW1UBp+wotNbXWck=";
  bunAndroidX64 = bunAndroid "x64" "sha256-wdeBmoRAdwG+GQTYczuaLgCUMsK4ATXhG0gsIX+lmKk=";

  androidApk = stdenvNoCC.mkDerivation {
    pname = "yutooob-android";
    inherit version;
    src = ../.;

    nativeBuildInputs = [
      bun
      nodejs_24
      pnpm
      pnpmConfigHook
      jdk21
      zip
      unzip
    ];

    inherit pnpmDeps;

    dontPatchShebangs = true;

    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = "1";
    YUTOOOB_COMMIT = commit;
    ANDROID_HOME = "${androidSdk}/libexec/android-sdk";
    BUN_ANDROID_ARM64 = "${bunAndroidArm64}/bun";
    BUN_ANDROID_X64 = "${bunAndroidX64}/bun";

    buildPhase = ''
      runHook preBuild

      export HOME=$TMPDIR
      export CI=true
      bun packages/android/scripts/build-apk.mjs

      runHook postBuild
    '';

    installPhase = ''
      runHook preInstall
      install -Dm644 packages/android/build/yutooob-android.apk $out/yutooob-android.apk
      runHook postInstall
    '';

    meta = {
      description = "Yutooob Android app with an on-device Bun backend";
      homepage = "https://lab.home.5kw.li/foldu/yutooob";
      license = with lib.licenses; [
        unlicense
        mit
      ];
      platforms = [ "x86_64-linux" ];
    };
  };
in
{
  inherit bunAndroidArm64 bunAndroidX64 androidApk;
}
