# The settings every website recording shares. record.sh puts this file in front of a recording's
# tape and fills @NAME@, @WIDTH@, @HEIGHT@, @FONT_SIZE@ and @PADDING@ from its size preset.
#
# VHS writes raw frames only, two PNG layers a frame without the padding, and the poster screenshot,
# into the recording's lab folder: record.sh encodes the web files from them. VHS's own mp4 and webm
# are 5-7 times larger and carry no colour tags. Paths in a tape must be relative.
#
# The video is the terminal's content only: no window bar, margin or radius. The page that shows it
# draws the frame in CSS (border, corners, dots, title), as the site's .tack-terminal and
# .demo-window do. Colours: the dark tokens of apps/website/styles/tokens.css, as the landing demo
# paints ANSI colours (.demo-* in apps/website/styles/landing.css).

Output frames/

Require tack
Require tree
Require git

Set Shell zsh
Set Width @WIDTH@
Set Height @HEIGHT@
Set FontFamily "JetBrains Mono"
Set FontSize @FONT_SIZE@
Set LineHeight 1.35
Set Padding @PADDING@
Set TypingSpeed 28ms
Set Framerate 30
Set WaitTimeout 30s
Set WaitPattern /\$$/
Set Theme { "name": "Tack Blueprint", "background": "#011422", "foreground": "#d3d8dc", "cursor": "#e2c1a0", "cursorAccent": "#011422", "selection": "#10304a", "black": "#031b31", "red": "#f2937f", "green": "#9fcba8", "yellow": "#f3cda3", "blue": "#90c2da", "magenta": "#e2c1a0", "cyan": "#7fd0d8", "white": "#d3d8dc", "brightBlack": "#839bae", "brightRed": "#f2937f", "brightGreen": "#9fcba8", "brightYellow": "#f3cda3", "brightBlue": "#90c2da", "brightMagenta": "#f3cda3", "brightCyan": "#7fd0d8", "brightWhite": "#f2efe8" }

Hide
Type `source "$TACK_DEMO_RC"`
Enter
Wait
