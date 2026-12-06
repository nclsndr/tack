# The shell the tapes type into. record.sh exports TACK_DEMO_LAB, TACK_DEMO_BIN and TACK_DEMO_NODE
# before it starts VHS; each tape sources this file while the recording is hidden.
#
# Everything Tack touches lives under the lab: HOME is $TACK_DEMO_LAB/home/you and the state is
# $HOME/.tack, so the real ~/.tack and agent folders are never read or written.

export HOME="$TACK_DEMO_LAB/home/you"
export TACK_STATE_DIR="$HOME/.tack"
export GIT_CONFIG_GLOBAL="$HOME/.gitconfig" GIT_CONFIG_NOSYSTEM=1
export PATH="$TACK_DEMO_BIN:$TACK_DEMO_NODE:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 COLORTERM=truecolor
unset NO_COLOR CI
# The agent markers of apps/cli/src/cli/human/terminal-context.ts: with any of them set, `tack
# explore` refuses to start. record.sh already starts VHS with a clean environment; this makes sure.
unset AI_AGENT CLAUDECODE CLAUDE_CODE CODEX_CI CODEX_SANDBOX CODEX_THREAD_ID CURSOR_AGENT \
  CURSOR_TRACE_ID GEMINI_CLI OPENCODE OPENCODE_CLIENT
cd "$HOME"

# The website demo's prompt: the home-relative folder, then `$`, in the brass accent
# (--tack-accent, #e2c1a0). Typed commands use bright white, the demo's command colour (#f2efe8).
setopt PROMPT_SUBST INTERACTIVE_COMMENTS
PROMPT='%F{#e2c1a0}%~ $%f '
RPROMPT=''
zle_highlight=(default:fg=#f2efe8)

# `tree` prints each folder it was given as typed, `~/code/app`, instead of the lab's absolute path.
tree() { command tree -C --noreport "$@" | sed "s|$HOME|~|"; }

# Clears the screen and the scrollback, so a ScrollUp in the tape stops at the caption.
wipe() { printf '\e[H\e[2J\e[3J'; }
# `step "caption"`: a cleared screen and the caption, in the demo's note style (muted, italic).
# The tape types it while the recording is hidden.
step() {
  wipe
  printf '\e[3;38;2;131;155;174m# %s\e[0m\n\n' "$1"
}
# `title "heading" "line"`: the opening card.
title() {
  wipe
  printf '\n\e[1;38;2;242;239;232m%s\e[0m\n' "$1"
  printf '\e[3;38;2;131;155;174m%s\e[0m\n\n' "$2"
}
clear
