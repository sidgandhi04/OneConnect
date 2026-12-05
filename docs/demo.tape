# VHS Tape for OneConnect README Demo GIF (docs/demo.gif)
# Prerequisite: `npm run build && npm link` (so `oneconnect` is on PATH) and `vhs` installed.
# Run from the repository root: `vhs docs/demo.tape`

Output docs/demo.gif

Set Shell "bash"
Set FontSize 15
Set Width 1100
Set Height 680
Set Padding 20
Set Theme "Catppuccin Mocha"

# Prepare an isolated temporary git repository offline
Hide
Type "DEMO_DIR=$(mktemp -d) && cp -r examples/demo-project/. \"$DEMO_DIR\" && cd \"$DEMO_DIR\" && git init -q && git config user.email dev@example.com && git config user.name Dev && git add . && git commit -qm 'init demo app'"
Enter
Sleep 1s
Type "clear"
Enter
Show

# 1. Initialize OneConnect
Type "oneconnect init --yes"
Enter
Sleep 2s

# 2. Agent A (antigravity) logs goal, decision, and intent, then stops mid-edit
Type "oneconnect checkpoint --agent antigravity --type goal --text 'Migrate auth to signed JWT tokens'"
Enter
Sleep 1s

Type "oneconnect checkpoint --agent antigravity --type intent --text 'Updating verifySessionToken in src/auth.ts' --files src/auth.ts"
Enter
Sleep 1s

Hide
Type "printf '\n// WIP: interrupted mid-edit\nexport function verifySessionToken() { return { valid: false }; }\n' > src/auth.ts"
Enter
Show

Type "# Agent A hits its usage limit mid-edit..."
Enter
Sleep 1.5s

# 3. Open Agent B (opencode), list agents, and choose antigravity
Type "oneconnect resume --list --agent opencode"
Enter
Sleep 2.5s

Type "oneconnect resume --agent opencode --from antigravity"
Enter
Sleep 3.5s

# 4. Open Agent C (cursor) on an unrelated task and choose none
Type "oneconnect resume --agent cursor --none"
Enter
Sleep 2.5s

Hide
Type "rm -rf \"$DEMO_DIR\""
Enter
