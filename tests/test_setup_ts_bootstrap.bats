#!/usr/bin/env bats
# The setup-ts bootstrap.sh template against fake `mise`, `brew` and `curl` first on PATH, with a
# temporary HOME.
# PATH holds only the fakes and the system directories, so on macOS the script runs under the
# system bash 3.2, the only bash a new laptop has.

bats_require_minimum_version 1.5.0

MIN_MISE_VERSION=2026.10.0
OLD_MISE_VERSION=2026.9.5
# Newer in its first field only, so a comparison that skips ahead to the second field calls it older.
NEW_MISE_VERSION=2027.1.0
BASH_SHIMS_LINE="eval \"\$(mise activate bash --shims)\""

setup() {
	BIN="$BATS_TEST_TMPDIR/bin"
	export HOME="$BATS_TEST_TMPDIR/home"
	LOCAL_BIN="$HOME/.local/bin"
	mkdir "$BIN" "$HOME"
	export FAKE_LOG="$BATS_TEST_TMPDIR/calls"
	touch "$FAKE_LOG"

	# bootstrap.sh reads min_version from the mise.toml beside it.
	REPO="$BATS_TEST_TMPDIR/repo"
	mkdir "$REPO"
	BOOTSTRAP="$REPO/bootstrap.sh"
	cp "${BOOTSTRAP_TEMPLATE:-$BATS_TEST_DIRNAME/../skills/setup-ts/references/bootstrap.sh}" "$BOOTSTRAP"
	printf 'min_version = "%s"\n' "$MIN_MISE_VERSION" >"$REPO/mise.toml"

	# An upgrade, by `mise self-update` or `brew upgrade`, raises a mise to this version.
	export FAKE_UPGRADE_VERSION="$MIN_MISE_VERSION"

	# Stands in for mise: prints FAKE_MISE_VERSION, or the version an upgrade of this copy wrote
	# beside it, and logs `self-update`, the one call whose effect the tests read.
	export FAKE_MISE="$BATS_TEST_TMPDIR/fake-mise"
	cat >"$FAKE_MISE" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
if [[ "$1" == --version ]]; then
  version="$FAKE_MISE_VERSION"
  [[ -f "$0.version" ]] && version="$(cat "$0.version")"
  printf '%s macos-arm64 (2026-10-01)\n' "$version"
elif [[ "$1" == self-update ]]; then
  printf 'mise self-update\n' >>"$FAKE_LOG"
  printf '%s' "$FAKE_UPGRADE_VERSION" >"$0.version"
fi
EOF
	chmod +x "$FAKE_MISE"

	# Stands in for curl: logs its call, and prints a mise.run installer that puts the fake mise in
	# ~/.local/bin.
	cat >"$BIN/curl" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
printf 'curl\n' >>"$FAKE_LOG"
printf 'mkdir -p "$HOME/.local/bin" && cp "$FAKE_MISE" "$HOME/.local/bin/mise"\n'
EOF
	chmod +x "$BIN/curl"
}

# Installs a fake brew whose prefix is the directory above it, so its mise is the one beside it.
# It installs the fake mise on `brew install mise`, and logs and upgrades the mise beside it on
# `brew upgrade mise`.
install_fake_brew() {
	cat >"$BIN/brew" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
case "$1" in
  --prefix) cd "$(dirname "$0")/.." && pwd; exit ;;
  install) cp "$FAKE_MISE" "$(dirname "$0")/mise" ;;
  upgrade)
    printf 'brew upgrade\n' >>"$FAKE_LOG"
    printf '%s' "$FAKE_UPGRADE_VERSION" >"$(dirname "$0")/mise.version"
    ;;
  *) ;;
esac
EOF
	chmod +x "$BIN/brew"
}

# Runs bootstrap.sh with login shell $1, the fake mise reporting version $2, and any further
# arguments as extra environment assignments.
run_bootstrap() {
	run --separate-stderr env PATH="$BIN:/usr/bin:/bin" SHELL="$1" FAKE_MISE_VERSION="$2" \
		"${@:3}" "$BOOTSTRAP"
}

@test "without mise, the profile runs the mise Homebrew installed" {
	install_fake_brew

	run_bootstrap /bin/zsh "$MIN_MISE_VERSION"

	[ "$status" -eq 0 ]
	run grep -F "\"$BIN/mise\"" "$HOME/.zprofile"
	[ "$status" -eq 0 ]
}

@test "without mise or Homebrew, fish's config calls the installed mise by its path" {
	run_bootstrap /opt/homebrew/bin/fish "$MIN_MISE_VERSION"

	[ "$status" -eq 0 ]
	run grep -F "\"$LOCAL_BIN/mise\"" "$HOME/.config/fish/config.fish"
	[ "$status" -eq 0 ]
}

@test "an older mise from Homebrew is upgraded with Homebrew" {
	install_fake_brew
	cp "$FAKE_MISE" "$BIN/mise"

	run_bootstrap /bin/zsh "$OLD_MISE_VERSION"

	[ "$status" -eq 0 ]
	[ "$(cat "$FAKE_LOG")" = 'brew upgrade' ]
}

@test "an older mise from the install script updates itself" {
	install_fake_brew
	mkdir -p "$LOCAL_BIN"
	cp "$FAKE_MISE" "$LOCAL_BIN/mise"

	run_bootstrap /bin/zsh "$OLD_MISE_VERSION"

	[ "$status" -eq 0 ]
	[ "$(cat "$FAKE_LOG")" = 'mise self-update' ]
}

@test "an older mise first on PATH updates itself even beside a Homebrew mise" {
	install_fake_brew
	cp "$FAKE_MISE" "$BIN/mise"
	mkdir -p "$LOCAL_BIN"
	cp "$FAKE_MISE" "$LOCAL_BIN/mise"

	run_bootstrap /bin/zsh "$OLD_MISE_VERSION" PATH="$LOCAL_BIN:$BIN:/usr/bin:/bin"

	[ "$status" -eq 0 ]
	[ "$(cat "$FAKE_LOG")" = 'mise self-update' ]
}

@test "a mise still older than the minimum after its upgrade fails naming its path" {
	cp "$FAKE_MISE" "$BIN/mise"

	run_bootstrap /bin/zsh "$OLD_MISE_VERSION" FAKE_UPGRADE_VERSION="$OLD_MISE_VERSION"

	[ "$status" -ne 0 ]
	[[ "$stderr" == *"$BIN/mise"* ]]
}

@test "a rerun with the minimum mise skips every step already done" {
	cp "$FAKE_MISE" "$BIN/mise"
	printf '%s\n' "$BASH_SHIMS_LINE" >"$HOME/.bash_profile"

	run_bootstrap /bin/bash "$MIN_MISE_VERSION"

	[ "$status" -eq 0 ]
	[ "$(cat "$FAKE_LOG")" = '' ]
	[ "$(cat "$HOME/.bash_profile")" = "$BASH_SHIMS_LINE" ]
}

@test "a mise newer than the minimum in its first field is not upgraded" {
	cp "$FAKE_MISE" "$BIN/mise"

	run_bootstrap /bin/bash "$NEW_MISE_VERSION"

	[ "$status" -eq 0 ]
	[ "$(cat "$FAKE_LOG")" = '' ]
}

@test "a zsh profile whose last line has no newline keeps that line whole" {
	cp "$FAKE_MISE" "$BIN/mise"
	printf 'export BANANA=1' >"$HOME/.zprofile"

	run_bootstrap /bin/zsh "$MIN_MISE_VERSION"

	[ "$status" -eq 0 ]
	[ "$(head -1 "$HOME/.zprofile")" = 'export BANANA=1' ]
	run sed -n 2p "$HOME/.zprofile"
	[[ "$output" == *"\"$BIN/mise\""* ]]
}

@test "a zsh profile whose last line ends in a newline gets the new line right after it" {
	cp "$FAKE_MISE" "$BIN/mise"
	printf 'export BANANA=1\n' >"$HOME/.zprofile"

	run_bootstrap /bin/zsh "$MIN_MISE_VERSION"

	[ "$status" -eq 0 ]
	run sed -n 2p "$HOME/.zprofile"
	[[ "$output" == *"\"$BIN/mise\""* ]]
}
