const INSTALL_OPTIONS = {
  npx: {
    prompt: "$",
    code: "npx oneconnect init",
    hint: "Detects your tools, writes marker-wrapped rules & hooks, then type <code>resume handoff</code> in any agent.",
  },
  global: {
    prompt: "$",
    code: "npm i -g oneconnect && oneconnect init",
    hint: "Recommended for instant hook and checkpoint execution with zero <code>npx</code> startup lag.",
  },
  mcp: {
    prompt: "$",
    code: "npx oneconnect init --mcp",
    hint: "Also registers the optional stdio MCP server (<code>oc_list_agents</code>, <code>oc_checkpoint</code>, <code>oc_resume</code>, <code>oc_salvage</code>, <code>oc_set_group</code>).",
  },
  agent: {
    prompt: ">",
    code: "Run npx oneconnect init in this project and tell me exactly what it changed.",
    hint: "Paste this straight into Claude Code, OpenCode, Kilo Code, Cursor, Antigravity, Codex, or Freebuff.",
  },
};

const SCOPE_SCENARIOS = {
  antigravity: {
    command: "oneconnect resume --agent opencode --from antigravity",
    tokens: 203,
    isolation: [
      { agent: "antigravity", state: "loaded" },
      { agent: "claude-code", state: "blocked" },
      { agent: "opencode", state: "self" },
    ],
    lines: [
      { cls: "hl-head", text: "# OneConnect Handoff Briefing" },
      { cls: "hl-dim", text: "Scope: --from antigravity  |  Requested by: opencode" },
      { cls: "", text: "" },
      { cls: "hl-warn", text: "⚠ INTERRUPTED WORK (1 unmatched intent)" },
      { cls: "", text: "  [intent] 01MB06ZN72MCA...  12 min ago" },
      { cls: "", text: "  Refactoring auth middleware to use session tokens" },
      { cls: "", text: "  Declared files: src/auth/middleware.ts, src/auth/session.ts" },
      { cls: "", text: "" },
      { cls: "hl-head", text: "## Goal & Decisions (antigravity)" },
      { cls: "", text: "  [goal]     Move auth checks from API keys to signed session tokens" },
      { cls: "", text: "  [decision] Short-lived tokens (15m) with rotating refresh cookie" },
      { cls: "", text: "" },
      { cls: "hl-head", text: "## Scoped Git State" },
      { cls: "hl-ok", text: "  M src/auth/middleware.ts   (+24 / -11)" },
      { cls: "hl-ok", text: "  M src/auth/session.ts      (+18 / -2)" },
      { cls: "hl-dim", text: "  (2 other changed files not attributed to selected agents)" },
    ],
  },
  "claude-code": {
    command: "oneconnect resume --agent opencode --from claude-code",
    tokens: 186,
    isolation: [
      { agent: "antigravity", state: "blocked" },
      { agent: "claude-code", state: "loaded" },
      { agent: "opencode", state: "self" },
    ],
    lines: [
      { cls: "hl-head", text: "# OneConnect Handoff Briefing" },
      { cls: "hl-dim", text: "Scope: --from claude-code  |  Requested by: opencode" },
      { cls: "", text: "" },
      { cls: "hl-ok", text: "✓ No interrupted intents for selected agent." },
      { cls: "", text: "" },
      { cls: "hl-head", text: "## Checkpoints (claude-code)" },
      { cls: "", text: "  [goal]    Add retry tests for Stripe payment webhooks" },
      { cls: "", text: "  [note]    Use exponential backoff with jitter on HTTP 429/5xx" },
      { cls: "", text: "  [handoff] All 8 webhook retry tests pass; ready for PR review" },
      { cls: "", text: "" },
      { cls: "hl-head", text: "## Scoped Git State" },
      { cls: "hl-ok", text: "  M tests/webhooks.test.ts   (+42 / -0)" },
      { cls: "hl-ok", text: "  M src/billing/retry.ts     (+19 / -4)" },
      { cls: "hl-dim", text: "  (2 other changed files not attributed to selected agents)" },
    ],
  },
  "team-a": {
    command: "oneconnect resume --agent opencode --group team-a",
    tokens: 284,
    isolation: [
      { agent: "antigravity", state: "loaded" },
      { agent: "claude-code", state: "blocked" },
      { agent: "opencode", state: "loaded" },
    ],
    lines: [
      { cls: "hl-head", text: "# OneConnect Handoff Briefing" },
      { cls: "hl-dim", text: "Scope: --group team-a (antigravity, opencode)" },
      { cls: "", text: "" },
      { cls: "hl-warn", text: "⚠ INTERRUPTED WORK (antigravity)" },
      { cls: "", text: "  Refactoring auth middleware to use session tokens" },
      { cls: "", text: "  Declared files: src/auth/middleware.ts, src/auth/session.ts" },
      { cls: "", text: "" },
      { cls: "hl-head", text: "## Recent Activity (opencode)" },
      { cls: "", text: "  [done] Added session expiry unit tests in tests/session.test.ts" },
      { cls: "", text: "  [note] Cookie parser expects HttpOnly + SameSite=Lax" },
      { cls: "", text: "" },
      { cls: "hl-head", text: "## Scoped Git State" },
      { cls: "hl-ok", text: "  M src/auth/middleware.ts   (+24 / -11)" },
      { cls: "hl-ok", text: "  M src/auth/session.ts      (+18 / -2)" },
      { cls: "hl-dim", text: "  (2 other changed files not attributed to selected agents)" },
    ],
  },
  all: {
    command: "oneconnect resume --agent opencode --all",
    tokens: 656,
    isolation: [
      { agent: "antigravity", state: "loaded" },
      { agent: "claude-code", state: "loaded" },
      { agent: "opencode", state: "loaded" },
    ],
    lines: [
      { cls: "hl-head", text: "# OneConnect Handoff Briefing" },
      { cls: "hl-dim", text: "Scope: --all (antigravity, claude-code, opencode)" },
      { cls: "", text: "" },
      { cls: "hl-warn", text: "⚠ INTERRUPTED WORK (antigravity)" },
      { cls: "", text: "  Refactoring auth middleware to use session tokens" },
      { cls: "", text: "" },
      { cls: "hl-head", text: "## antigravity (auth)" },
      { cls: "", text: "  [goal]     Move auth checks to signed session tokens" },
      { cls: "", text: "  [decision] Short-lived tokens (15m) + rotating refresh cookie" },
      { cls: "", text: "" },
      { cls: "hl-head", text: "## claude-code (billing)" },
      { cls: "", text: "  [handoff] All 8 webhook retry tests pass; ready for PR review" },
      { cls: "", text: "" },
      { cls: "hl-head", text: "## opencode (auth)" },
      { cls: "", text: "  [done] Added session expiry unit tests" },
      { cls: "", text: "" },
      { cls: "hl-head", text: "## Full Git State (4 changed files)" },
      { cls: "hl-ok", text: "  M src/auth/middleware.ts   (+24 / -11)" },
      { cls: "hl-ok", text: "  M src/auth/session.ts      (+18 / -2)" },
      { cls: "hl-ok", text: "  M tests/webhooks.test.ts   (+42 / -0)" },
      { cls: "hl-ok", text: "  M src/billing/retry.ts     (+19 / -4)" },
    ],
  },
  none: {
    command: "oneconnect resume --agent opencode --none",
    tokens: 41,
    isolation: [
      { agent: "antigravity", state: "blocked" },
      { agent: "claude-code", state: "blocked" },
      { agent: "opencode", state: "self" },
    ],
    lines: [
      { cls: "hl-head", text: "# OneConnect Clean Start" },
      { cls: "hl-dim", text: "Scope: --none  |  Requested by: opencode" },
      { cls: "", text: "" },
      { cls: "hl-ok", text: "✓ No agent memory loaded." },
      { cls: "hl-ok", text: "✓ No git diff loaded." },
      { cls: "", text: "" },
      { cls: "hl-dim", text: "Starting fresh in this workspace. New checkpoints will be" },
      { cls: "hl-dim", text: "scoped exclusively under .oneconnect/agents/opencode/." },
    ],
  },
};

const TOOLS = [
  {
    name: "Claude Code",
    status: "full",
    hooks: true,
    instructions: "CLAUDE.md / .claude/CLAUDE.md / CLAUDE.local.md (or AGENTS.md)",
    autoHook: ".claude/settings.json (PostToolUse, Stop, SessionEnd)",
    mcp: ".mcp.json",
    note: "Ready immediately after init. Restart if already open.",
  },
  {
    name: "OpenCode",
    status: "full",
    hooks: true,
    instructions: "AGENTS.md + .opencode/commands/ & skills/",
    autoHook: ".opencode/plugins/oneconnect.js (tool.execute.after, session.idle)",
    mcp: "opencode.json / .opencode/opencode.json",
    note: "Zero-dep local plugin auto-loads on startup (0 LLM tokens).",
  },
  {
    name: "Kilo Code",
    status: "full",
    hooks: true,
    instructions: ".kilo/rules/oneconnect.md (registered in kilo.jsonc)",
    autoHook: ".kilo/plugins/oneconnect.js (tool.execute.after, session.idle)",
    mcp: ".kilo/kilo.jsonc / kilo.jsonc",
    note: "Updates legacy .kilocode/ only when already present.",
  },
  {
    name: "OpenAI Codex CLI",
    status: "full",
    hooks: true,
    instructions: "AGENTS.override.md (if non-empty) or AGENTS.md",
    autoHook: ".codex/hooks.json (PostToolUse, Stop, SessionEnd)",
    mcp: ".codex/config.toml",
    note: "Requires marking the project folder trusted in Codex once.",
  },
  {
    name: "Cursor",
    status: "full",
    hooks: true,
    instructions: ".cursor/rules/oneconnect.mdc + commands/",
    autoHook: ".cursor/hooks.json (afterFileEdit, stop)",
    mcp: ".cursor/mcp.json",
    note: "Pointer rule keeps standing context at ~443 tokens total.",
  },
  {
    name: "Antigravity",
    status: "full",
    hooks: true,
    instructions: ".agents/rules/oneconnect.md (+ GEMINI.md if present)",
    autoHook: ".agents/hooks.json (PostToolUse, Stop)",
    mcp: ".agents/mcp_config.json",
    note: "Installs shared .agents/skills/resume-handoff/SKILL.md.",
  },
  {
    name: "Freebuff",
    status: "partial",
    hooks: false,
    instructions: "AGENTS.md + .agents/skills/resume-handoff/SKILL.md",
    autoHook: "Desktop Settings > Hooks (project file format unverified)",
    mcp: ".agents/mcp.json",
    note: "Approve local MCP & hooks in Freebuff Desktop when prompted.",
  },
];

// Install tabs & copy
const installTabs = document.querySelectorAll(".install-tab");
const installPrompt = document.getElementById("install-prompt");
const installCode = document.getElementById("install-code");
const installHint = document.getElementById("install-hint");
const copyBtn = document.getElementById("copy-install-btn");
const copyLabel = document.getElementById("copy-install-label");

let currentCmd = INSTALL_OPTIONS.npx.code;

installTabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    const key = tab.dataset.install;
    const cfg = INSTALL_OPTIONS[key];
    if (!cfg) return;
    installTabs.forEach((t) => {
      const isActive = t === tab;
      t.classList.toggle("active", isActive);
      t.setAttribute("aria-selected", String(isActive));
    });
    installPrompt.textContent = cfg.prompt;
    installCode.textContent = cfg.code;
    installHint.innerHTML = cfg.hint;
    currentCmd = cfg.code;
  });
});

async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  document.execCommand("copy");
  ta.remove();
}

copyBtn.addEventListener("click", async () => {
  await copyText(currentCmd);
  copyBtn.classList.add("copied");
  copyLabel.textContent = "Copied";
  setTimeout(() => {
    copyBtn.classList.remove("copied");
    copyLabel.textContent = "Copy";
  }, 1600);
});

const ctaCopyBtn = document.getElementById("copy-cta-btn");
const ctaCopyTag = document.getElementById("copy-cta-tag");
ctaCopyBtn.addEventListener("click", async () => {
  await copyText("npx oneconnect init");
  ctaCopyTag.textContent = "Copied!";
  setTimeout(() => {
    ctaCopyTag.textContent = "Copy";
  }, 1600);
});

// Interactive Scoping Simulator
const simButtons = document.querySelectorAll(".sim-choice");
const simCmd = document.getElementById("sim-command");
const simOutput = document.getElementById("sim-output");
const simTokens = document.getElementById("sim-tokens");
const simFill = document.getElementById("sim-budget-fill");
const isoList = document.getElementById("isolation-list");

function escapeHtml(str) {
  return str
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function renderScope(scopeKey) {
  const data = SCOPE_SCENARIOS[scopeKey];
  if (!data) return;

  simCmd.textContent = data.command;
  simOutput.innerHTML = data.lines
    .map((l) =>
      l.cls
        ? `<span class="${l.cls}">${escapeHtml(l.text)}</span>`
        : escapeHtml(l.text),
    )
    .join("\n");

  simTokens.textContent = `~${data.tokens} tokens`;
  const pct = Math.min(100, Math.max(3, Math.round((data.tokens / 2000) * 100)));
  simFill.style.width = `${pct}%`;

  isoList.innerHTML = data.isolation
    .map((row) => {
      if (row.state === "loaded") {
        return `<li><span>${row.agent}</span><span class="iso-loaded">● loaded</span></li>`;
      }
      if (row.state === "self") {
        return `<li><span>${row.agent}</span><span class="hl-dim">○ requesting</span></li>`;
      }
      return `<li><span>${row.agent}</span><span class="iso-blocked">✕ blocked</span></li>`;
    })
    .join("");
}

simButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    simButtons.forEach((b) => {
      const isActive = b === btn;
      b.classList.toggle("active", isActive);
      b.setAttribute("aria-selected", String(isActive));
    });
    renderScope(btn.dataset.scope);
  });
});

renderScope("antigravity");

// Tool Support Grid & Filters
const supportGrid = document.getElementById("support-grid");
const filterPills = document.querySelectorAll(".filter-pill");

function renderTools(filter) {
  const filtered = TOOLS.filter((t) => {
    if (filter === "all") return true;
    if (filter === "hooks") return t.hooks;
    return t.status === filter;
  });

  supportGrid.innerHTML = filtered
    .map((t) => {
      const statusCls = t.status === "full" ? "status-full" : "status-partial";
      return `
        <article class="tool-card">
          <div class="tool-top">
            <span class="tool-name">${escapeHtml(t.name)}</span>
            <span class="tool-status ${statusCls}">${t.status}</span>
          </div>
          <div class="tool-specs">
            <div class="tool-spec-row">
              <span class="tool-spec-key">Instructions</span>
              <span class="tool-spec-val">${escapeHtml(t.instructions)}</span>
            </div>
            <div class="tool-spec-row">
              <span class="tool-spec-key">Auto-checkpoint</span>
              <span class="tool-spec-val">${escapeHtml(t.autoHook)}</span>
            </div>
            <div class="tool-spec-row">
              <span class="tool-spec-key">MCP (--mcp)</span>
              <span class="tool-spec-val">${escapeHtml(t.mcp)}</span>
            </div>
          </div>
          <div class="tool-foot">${escapeHtml(t.note)}</div>
        </article>
      `;
    })
    .join("");
}

filterPills.forEach((pill) => {
  pill.addEventListener("click", () => {
    filterPills.forEach((p) => p.classList.toggle("active", p === pill));
    renderTools(pill.dataset.filter);
  });
});

renderTools("all");

// Interactive Terminal Playback (replaces raster demo.gif)
const PLAYBACK_SCENES = [
  {
    pill: "terminal · ~/demo-project",
    caption: "One command detects your tools and prints honest setup status.",
    lines: [
      { cls: "cmd", prompt: "$ ", text: "oneconnect init --tools all" },
      { cls: "hl-dim", text: "Initialized OneConnect in ~/demo-project" },
      { cls: "hl-dim", text: "Adapters: agents-md, claude-code, opencode, codex, kilo, cursor, antigravity, freebuff" },
      { cls: "hl-dim", text: ".oneconnect/ is gitignored (private)" },
      { cls: "", text: "" },
      { cls: "hl-head", text: "Setup status:" },
      { cls: "hl-ok", text: "  [READY]  opencode     Good to go — auto-checkpoint plugin installed" },
      { cls: "hl-ok", text: "  [READY]  kilo         Good to go — auto-checkpoint plugin + instructions" },
      { cls: "hl-ok", text: "  [READY]  claude-code  Good to go — hooks & skill configured" },
      { cls: "hl-warn", text: "  [ACTION] codex        Mark this project trusted in Codex once" },
      { cls: "hl-warn", text: "  [ACTION] freebuff     Approve hooks in Settings > Hooks" },
    ],
  },
  {
    pill: "agent A · antigravity",
    caption: "Antigravity logs one task intent, edits auth code, and hits its limit suddenly.",
    lines: [
      { cls: "cmd", prompt: "$ ", text: "oneconnect checkpoint --agent antigravity --type intent --text \"Refactor auth middleware\" --files src/auth.ts" },
      { cls: "hl-ok", text: "Checkpoint 01MB06ZN72MCA recorded for antigravity (intent)" },
      { cls: "", text: "" },
      { cls: "hl-dim", text: "# antigravity edits src/auth.ts..." },
      { cls: "hl-dim", text: "# PostToolUse hook auto-logs edit (0 LLM tokens)" },
      { cls: "", text: "" },
      { cls: "hl-warn", text: "✕ Usage limit reached — session terminated mid-edit." },
      { cls: "hl-warn", text: "  No summary or handoff checkpoint could be written." },
      { cls: "hl-dim", text: "  (Meanwhile, claude-code has separate billing notes in the same repo.)" },
    ],
  },
  {
    pill: "agent B · opencode",
    caption: "OpenCode lists memory, waits for your pick, and recovers only antigravity.",
    lines: [
      { cls: "cmd", prompt: "> ", text: "resume handoff" },
      { cls: "hl-dim", text: "$ oneconnect resume --list --agent opencode" },
      { cls: "hl-warn", text: "  1. antigravity  just now   \"Refactor auth middleware\"  ! interrupted work" },
      { cls: "hl-dim", text: "  2. claude-code  14 min ago \"Webhook retry tests\"" },
      { cls: "hl-head", text: "Choose numbers, agent names, a group, \"all\", or \"none\"." },
      { cls: "", text: "" },
      { cls: "cmd", prompt: "> ", text: "1" },
      { cls: "hl-ok", text: "✓ Loaded antigravity only · claude-code stays blocked" },
      { cls: "hl-warn", text: "  ! Unmatched intent -> src/auth.ts (+24 / -11 uncommitted diff)" },
      { cls: "hl-dim", text: "  (2 other changed files not attributed to selected agents)" },
    ],
  },
  {
    pill: "agent C · kilo (unrelated task)",
    caption: "Working on something else? Pass none for a guaranteed clean slate.",
    lines: [
      { cls: "cmd", prompt: "> ", text: "resume handoff none" },
      { cls: "hl-dim", text: "$ oneconnect resume --agent kilo --none" },
      { cls: "", text: "" },
      { cls: "hl-ok", text: "✓ Clean start for kilo." },
      { cls: "hl-ok", text: "✓ No agent memory loaded." },
      { cls: "hl-ok", text: "✓ No git diff loaded." },
      { cls: "", text: "" },
      { cls: "hl-dim", text: "New edits are auto-recorded under .oneconnect/agents/kilo/log.jsonl" },
      { cls: "hl-dim", text: "via .kilo/plugins/oneconnect.js — zero reminders, zero extra LLM tokens." },
    ],
  },
];

const sceneTabs = document.querySelectorAll(".scene-tab");
const pbOutput = document.getElementById("pb-output");
const pbPill = document.getElementById("pb-agent-pill");
const pbCaption = document.getElementById("pb-caption");
const pbToggle = document.getElementById("pb-toggle");
const pbToggleLabel = document.getElementById("pb-toggle-label");
const pbReplay = document.getElementById("pb-replay");
const pbProgressFill = document.getElementById("pb-progress-fill");

const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const SCENE_DURATION_MS = 5200;

let activeScene = 0;
let pbPlaying = !prefersReduced;
let pbElapsed = 0;
let pbLineShown = 0;
let pbTimer = null;
let pbVisible = false;

function formatSceneLine(line) {
  if (line.cls === "cmd") {
    return `<span class="hl-prompt">${escapeHtml(line.prompt || "$ ")}</span><span class="hl-cmd">${escapeHtml(line.text)}</span>`;
  }
  if (line.cls) {
    return `<span class="${line.cls}">${escapeHtml(line.text)}</span>`;
  }
  return escapeHtml(line.text);
}

function drawScene(index, showAllLines = false) {
  const scene = PLAYBACK_SCENES[index];
  if (!scene || !pbOutput) return;

  activeScene = index;
  pbPill.textContent = scene.pill;
  pbCaption.textContent = scene.caption;

  sceneTabs.forEach((tab, idx) => {
    const isActive = idx === index;
    tab.classList.toggle("active", isActive);
    tab.setAttribute("aria-selected", String(isActive));
  });

  const count = showAllLines ? scene.lines.length : Math.min(scene.lines.length, pbLineShown);
  const rendered = scene.lines.slice(0, count).map(formatSceneLine).join("\n");
  const cursor = pbPlaying && count < scene.lines.length ? '<span class="pb-cursor" aria-hidden="true"></span>' : "";
  pbOutput.innerHTML = rendered + cursor;
}

function startScene(index, immediate = false) {
  pbElapsed = 0;
  const scene = PLAYBACK_SCENES[index];
  pbLineShown = immediate ? scene.lines.length : 1;
  pbProgressFill.style.width = immediate ? "100%" : "0%";
  drawScene(index, immediate);
}

function setPlaying(next) {
  pbPlaying = next;
  if (pbToggle) {
    pbToggle.classList.toggle("paused", !pbPlaying);
    pbToggle.setAttribute("aria-label", pbPlaying ? "Pause walkthrough" : "Play walkthrough");
    pbToggleLabel.textContent = pbPlaying ? "Pause" : "Play";
  }
  drawScene(activeScene, !pbPlaying && pbLineShown >= PLAYBACK_SCENES[activeScene].lines.length);
}

function tickPlayback() {
  if (!pbPlaying || !pbVisible) return;
  pbElapsed += 100;
  const scene = PLAYBACK_SCENES[activeScene];
  const progress = Math.min(100, (pbElapsed / SCENE_DURATION_MS) * 100);
  pbProgressFill.style.width = `${progress}%`;

  const stepInterval = Math.max(220, Math.floor((SCENE_DURATION_MS * 0.58) / scene.lines.length));
  const expectedLines = Math.min(scene.lines.length, Math.floor(pbElapsed / stepInterval) + 1);
  if (expectedLines !== pbLineShown) {
    pbLineShown = expectedLines;
    drawScene(activeScene, false);
  }

  if (pbElapsed >= SCENE_DURATION_MS) {
    const nextScene = (activeScene + 1) % PLAYBACK_SCENES.length;
    startScene(nextScene, false);
  }
}

sceneTabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    const idx = Number(tab.dataset.scene);
    startScene(idx, !pbPlaying);
  });
});

if (pbToggle) {
  pbToggle.addEventListener("click", () => setPlaying(!pbPlaying));
}

if (pbReplay) {
  pbReplay.addEventListener("click", () => {
    setPlaying(true);
    startScene(0, false);
  });
}

if (prefersReduced) {
  setPlaying(false);
  startScene(0, true);
} else {
  startScene(0, true);
  pbTimer = setInterval(tickPlayback, 100);
  const playbackSection = document.getElementById("playback");
  if (playbackSection && "IntersectionObserver" in window) {
    const pbObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          pbVisible = entry.isIntersecting;
          if (pbVisible && pbElapsed === 0 && pbPlaying) {
            startScene(activeScene, false);
          }
        });
      },
      { threshold: 0.2 },
    );
    pbObserver.observe(playbackSection);
  } else {
    pbVisible = true;
  }
}

// Scroll reveal (respects reduced motion)
const revealEls = document.querySelectorAll(".reveal");

if (prefersReduced || !("IntersectionObserver" in window)) {
  revealEls.forEach((el) => el.classList.add("in"));
} else {
  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("in");
          observer.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.12 },
  );
  revealEls.forEach((el) => observer.observe(el));
}
