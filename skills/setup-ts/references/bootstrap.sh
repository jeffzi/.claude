#!/usr/bin/env bash
# Set up this repo on a laptop: install mise, or upgrade it below mise.toml's min_version, put its
# shims on PATH in the login shell's profile, then install the pinned tools, the npm
# dependencies and the git hooks. A rerun skips every step already done.
#
# Runs under bash 3.2, the only bash a new Mac has.
set -euo pipefail

readonly LOCAL_MISE="$HOME/.local/bin/mise"

die() {
  printf 'bootstrap.sh: %s\n' "$1" >&2
  exit 1
}

# Prints the mise to use, or nothing when none is installed. The install script puts mise in
# ~/.local/bin, which may not be on PATH yet.
find_mise() {
  command -v mise || { [[ -x "$LOCAL_MISE" ]] && printf '%s\n' "$LOCAL_MISE"; } || true
}

# Succeeds when the mise at path $1 is Homebrew's. Another mise may sit beside Homebrew's on PATH,
# so having the formula installed does not make $1 Homebrew's.
is_homebrew_mise() {
  command -v brew >/dev/null && [[ "$1" == "$(brew --prefix)/bin/mise" ]]
}

# Succeeds when version $1 is at least version $2, in sort -V's version order.
version_at_least() {
  local sorted
  sorted="$(printf '%s\n' "$2" "$1" | sort -V)"
  [[ "${sorted%%$'\n'*}" == "$2" ]]
}

# Appends the line that puts mise's shims on PATH to the login shell's profile, unless the
# profile already has one. Appending puts it after any line that loads Homebrew's environment,
# so mise's tools come before Homebrew's. The line calls mise at path $1, because mise need not
# be on PATH when the profile runs.
add_shims() {
  local mise_cmd="\"$1\"" shell profile line
  shell="$(basename "${SHELL:-}")"
  case "$shell" in
  zsh) profile="$HOME/.zprofile" line="eval \"\$($mise_cmd activate zsh --shims)\"" ;;
  bash) profile="$HOME/.bash_profile" line="eval \"\$($mise_cmd activate bash --shims)\"" ;;
  fish) profile="$HOME/.config/fish/config.fish" line="$mise_cmd activate fish --shims | source" ;;
  *)
    printf 'bootstrap.sh: no profile known for %s; put mise'"'"'s shims on PATH yourself.\n' \
      "${shell:-an unset SHELL}" >&2
    return 0
    ;;
  esac
  if [[ -f "$profile" ]] && grep -qF "activate $shell --shims" "$profile"; then
    return 0
  fi
  mkdir -p "$(dirname "$profile")"
  # A profile whose last line has no newline would run the two lines together.
  if [[ -s "$profile" && -n "$(tail -c 1 "$profile")" ]]; then
    printf '\n' >>"$profile"
  fi
  printf '%s\n' "$line" >>"$profile"
  printf 'Added mise'"'"'s shims to %s.\n' "$profile"
}

main() {
  cd "$(dirname "$0")" || die "cannot enter the repository directory."
  local min_version mise_bin version
  min_version="$(sed -n 's/^min_version = "\(.*\)"$/\1/p' mise.toml)"
  [[ -n "$min_version" ]] || die "mise.toml names no min_version."

  mise_bin="$(find_mise)"
  if [[ -z "$mise_bin" ]]; then
    if command -v brew >/dev/null; then
      brew install mise
    else
      curl -fsSL https://mise.run | sh
    fi
    hash -r
    mise_bin="$(find_mise)"
    [[ -n "$mise_bin" ]] || die "mise is still missing after installing it."
  else
    version="$("$mise_bin" --version)"
    if ! version_at_least "${version%% *}" "$min_version"; then
      if is_homebrew_mise "$mise_bin"; then
        brew upgrade mise
      else
        "$mise_bin" self-update --yes
      fi
      version="$("$mise_bin" --version)"
      version_at_least "${version%% *}" "$min_version" ||
        die "$mise_bin is still older than $min_version after its upgrade."
    fi
  fi

  add_shims "$mise_bin"
  # Set before mise starts: its auto-install runs before the task sets its own environment.
  UV_NO_BUILD=1 "$mise_bin" exec -- task install
  printf '\nDone. Open a new terminal, then run task test to check the setup.\n'
}

main "$@"
