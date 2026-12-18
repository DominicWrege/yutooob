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
    echo "The tag starts .github/workflows/release-desktop.yml, which builds"
    echo "and publishes the AppImage, Windows installer, and macOS builds."
