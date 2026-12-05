# Contributing to OneConnect

Thank you for helping keep OneConnect accurate across fast-moving AI coding tools!

Tool config paths, rule frontmatter, and hook schemas change frequently. Adding or updating an adapter takes about 20–40 lines of TypeScript plus a fixture test.

---

## Adding or Fixing a Tool Adapter

1. **Verify against official docs first** and update `docs/research.md` with the source URL and date checked.
2. **Create or edit `src/adapters/<tool>.ts`** implementing `Adapter` from `src/adapters/types.ts`:

```ts
import type { Adapter } from "./types.js";

export const myToolAdapter: Adapter = {
  id: "my-tool",
  displayName: "My Tool",
  detect(projectDir) {
    return fs.existsSync(path.join(projectDir, ".my-tool"));
  },
  files(ctx) {
    return [
      {
        path: ".my-tool/rules/oneconnect.md",
        content: buildInstructionSnippet("my-tool"),
        mode: "replace",
      },
    ];
  },
  mcp(ctx) {
    return [makeMcpServersFileWrite(".my-tool/mcp.json", "my-tool")];
  },
  doctor(projectDir) {
    return [];
  },
  status: "full",
};
```

3. **Keep templates separate** under `src/adapters/templates/<tool>.ts` and reuse `buildInstructionSnippet("<tool-id>")` so `--agent <id>` is baked into tool-specific files.
4. **Register the adapter** in `src/adapters/registry.ts` (`TOOL_ADAPTERS`) and export it from `src/index.ts`.
5. **Write a fixture test** in `tests/adapter-<tool>.test.ts` verifying:
   - Auto-detection on realistic config files (and `--tools <id>`)
   - `init` twice produces byte-for-byte identical files
   - `uninstall` restores pre-existing files byte-for-byte (and removes created files/empty folders)
   - `doctor` catches missing, broken, or conflicting config files
   - Hook payload parsing (if the tool supports hooks)

---

## Development Commands

```bash
npm install
npm run typecheck
npm run build
npm test
```

If an existing tool changed its config paths or hook format, please open an issue using the **Tool config changed** template or submit a PR updating the adapter and `docs/research.md`.
