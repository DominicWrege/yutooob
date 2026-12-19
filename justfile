# Task list. The toolchain, including just, lives in the flake dev shell.
set shell := ["bash", "-euo", "pipefail", "-c"]

# List the available tasks.
default:
    @just --list

# Refuse a bad release before it changes any files.
_release-preflight target:
    #!/usr/bin/env bash
    set -euo pipefail

    case "{{ target }}" in
        major|minor|patch) ;;
        *)
            echo "release: target must be major, minor, or patch" >&2
            exit 2
            ;;
    esac

    dirty="$(git status --porcelain)"
    if [ -n "$dirty" ]; then
        printf 'release: the tree is dirty:\n%s\n' "$dirty" >&2
        exit 1
    fi

    branch="$(git rev-parse --abbrev-ref HEAD)"
    if [ "$branch" != "master" ]; then
        echo "release: on $branch, not master" >&2
        exit 1
    fi

    if ! git remote get-url origin >/dev/null 2>&1; then
        echo "release: no 'origin' remote" >&2
        exit 1
    fi

# Cut a release: bump the desktop version, commit, tag, and push to origin.
# Origin auto-pushes to GitHub, where the release workflow publishes the builds.
[confirm]
release target: (_release-preflight target)
    #!/usr/bin/env bash
    set -euo pipefail

    next="$(node scripts/bump-desktop-version.mjs {{ target }} --dry-run)"
    tag="v$next"
    if git rev-parse -q --verify "refs/tags/$tag" >/dev/null; then
        echo "release: $tag already exists" >&2
        exit 1
    fi

    node scripts/bump-desktop-version.mjs {{ target }} >/dev/null
    git add \
        packages/desktop/package.json \
        packages/desktop/src-tauri/tauri.conf.json \
        packages/desktop/src-tauri/Cargo.toml \
        packages/desktop/src-tauri/Cargo.lock
    git commit -m "release: $tag"
    git tag -a "$tag" -m "Yutooob $next"

    git push origin HEAD
    git push origin "$tag"

    echo
    echo "$tag is pushed to origin, which auto-pushes it to GitHub."
    echo "The tag starts .github/workflows/release.yml, which builds and publishes"
    echo "the AppImage, Windows installer, macOS DMG, Android APK, and container images."

# Build the Android app (run inside `nix develop .#android`, or with an
# Android SDK 35, JDK, zip and Bun available).
android-build:
    bun packages/android/scripts/build-apk.mjs

# Install the built APK on the connected device or emulator.
android-install: android-build
    adb install -r packages/android/build/yutooob-android.apk

# Build, install, and launch the Android app.
android-run: android-install
    adb shell am start -n li.home.kw5.yutooob/.MainActivity

# Merge changes from shithub/master into local master.
merge-shithub:
    node scripts/merge-shithub.mjs
