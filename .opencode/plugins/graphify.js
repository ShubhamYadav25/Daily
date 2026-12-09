// graphify OpenCode plugin — enforced graphify-first workflow for this repo.
//
// Behavior (when graphify-out/graph.json exists):
// 1. The first grep/glob/read of source code (or search-style shell command)
//    in a session is blocked with instructions to query the graph first.
//    Retry the same call afterwards to proceed if the graph cannot answer.
// 2. Every user prompt gets a persistent "graphify-first" instruction entry.
// 3. After an edit/write to a code file, `graphify update .` is run
//    automatically (debounced, detached, AST-only — no LLM cost).
// Escape hatch: launch OpenCode with GRAPHIFY_GUARD=off to disable 1 and 3.
//
// One file for both runtimes. OpenCode 2 reads `id` and `setup()` from the
// default export; OpenCode 1 (1.3.4+) reads `server()` from it. Each ignores
// the other's function. Nothing is imported from an opencode package: a plain
// file in .opencode/plugins/ cannot resolve one.
//
// IMPORTANT: keep the reminder string free of backticks and $(...) constructs.
// The shell hook prepends `echo "<reminder>" ; <cmd>`; backticks inside the
// double-quoted echo trigger command substitution on some shells.
import { existsSync } from "fs";
import { spawn } from "child_process";
import { homedir } from "os";
import { join } from "path";

const REMINDER =
  'echo "[graphify] knowledge graph at graphify-out/. For focused questions, run graphify query with your question (scoped subgraph, usually much smaller than GRAPH_REPORT.md) instead of grepping raw files. Read GRAPH_REPORT.md only for broad architecture context." ; ';

const BLOCK =
  "[graphify-first] Check the knowledge graph before searching or reading source code. Run via shell first: graphify query \"<your question>\" for broad questions, or graphify def NAME / graphify callers NAME / graphify callees NAME / graphify outline FILE for precise lookups. Then read only the file:line the graph points to. If the graph cannot answer, retry this same tool call as-is.";

const RULES =
  "GRAPHIFY-FIRST WORKFLOW (mandatory in this repo): 1) graphify-out/graph.json exists. Before any grep/glob/read/search of source code for a codebase question, run graphify query/def/callers/callees/chain/outline/importers/tests via shell and use the returned file:line locations; read raw files only at those locations. 2) After implementing a feature or changing code, run graphify update . before reporting done (the plugin also auto-runs it debounced after edit/write tools; changes made via shell or scripts need the manual run). 3) Exceptions: work on the graph/plugin setup itself, non-code files (md/txt/config), or when graphify returns no match — then search directly. Escape hatch: GRAPHIFY_GUARD=off disables the blocking guard and auto-update.";

const SHELL_TOOLS = new Set(["shell", "bash"]);
const SEARCH_TOOLS = new Set(["grep", "glob"]);
const EDIT_TOOLS = new Set(["edit", "write", "patch"]);
const CODE_EXT = /\.(js|mjs|cjs|ts|tsx|jsx|html|css|py|json)$/i;
const GRAPHIFY_CMDS =
  /\bgraphify\s+(query|def|callers|callees|chain|explain|path|outline|importers|tests|section|god-nodes|affected|cycles|update|extract|cluster-only)\b/;
const SEARCH_SHELL =
  /(\brg\b|\bgrep\b|\bfindstr\b|select-string|Get-ChildItem[^;\n]*-Recurse)/i;
// Setup/docs files are always readable without a graph query first.
const WHITELIST =
  /(^|\/)(\.opencode|graphify-out)(\/|$)|(^|\/)(AGENTS\.md|\.gitignore|\.graphifyignore|\.gitattributes|Readme\.md)$/i;
const SKIP_UPDATE =
  /(^|\/)(\.opencode|graphify-out|\.git)(\/|$)/i;

// One shared record across plugin copies (a project and a directory above it
// can each hold a copy; OpenCode 2 fails the second with the same id).
const state = (globalThis.__graphifyGuard ??= {
  reminded: new Set(),
  queried: new Set(),
  warned: new Set(),
  timers: new Map(),
});

const guardOff = () => process.env.GRAPHIFY_GUARD === "off";
const hasGraph = (directory) =>
  !!directory && existsSync(join(directory, "graphify-out", "graph.json"));
const norm = (p) => String(p || "").replace(/\\/g, "/");

const targetPath = (input) => {
  const direct =
    input?.filePath || input?.path || input?.file_path || input?.filepath || "";
  if (direct) return norm(direct);
  // Fallback: first string value that looks like a code path.
  for (const v of Object.values(input || {})) {
    if (typeof v === "string" && CODE_EXT.test(v) && v.length < 500) return norm(v);
  }
  return "";
};

const warnOnce = (key) => {
  if (state.warned.has(key)) return false;
  state.warned.add(key);
  return true;
};

function checkBefore(tool, input, key, directory) {
  if (!hasGraph(directory)) return;
  if (SHELL_TOOLS.has(tool)) {
    const cmd = typeof input?.command === "string" ? input.command : "";
    if (
      !guardOff() &&
      SEARCH_SHELL.test(cmd) &&
      !state.queried.has(key) &&
      warnOnce(key)
    ) {
      throw new Error(BLOCK);
    }
    return;
  }
  if (guardOff() || state.queried.has(key)) return;
  if (SEARCH_TOOLS.has(tool)) {
    if (warnOnce(key)) throw new Error(BLOCK);
    return;
  }
  if (tool === "read") {
    const p = targetPath(input);
    if (!p || WHITELIST.test(p) || !CODE_EXT.test(p)) return;
    if (warnOnce(key)) throw new Error(BLOCK);
  }
}

function scheduleUpdate(directory) {
  if (guardOff() || !hasGraph(directory)) return;
  const timers = state.timers;
  if (timers.has(directory)) clearTimeout(timers.get(directory));
  const timer = setTimeout(() => {
    timers.delete(directory);
    try {
      const local = join(
        homedir(),
        ".local",
        "bin",
        process.platform === "win32" ? "graphify.exe" : "graphify",
      );
      const child = spawn(existsSync(local) ? local : "graphify", ["update", "."], {
        cwd: directory,
        detached: true,
        stdio: "ignore",
        windowsHide: true,
      });
      child.on("error", () => {});
      child.unref();
    } catch {}
  }, 1500);
  timer.unref?.();
  timers.set(directory, timer);
}

function checkAfter(tool, input, key, directory, ok) {
  if (!ok || !hasGraph(directory)) return;
  if (
    SHELL_TOOLS.has(tool) &&
    GRAPHIFY_CMDS.test(typeof input?.command === "string" ? input.command : "")
  ) {
    state.queried.add(key);
    return;
  }
  if (EDIT_TOOLS.has(tool)) {
    const p = targetPath(input);
    if (!p || SKIP_UPDATE.test(p) || !CODE_EXT.test(p)) return;
    scheduleUpdate(directory);
  }
}

const location = [...import.meta.url].reduce(
  (hash, ch) => (Math.imul(hash, 31) + ch.charCodeAt(0)) >>> 0,
  7,
);

export default {
  id: `graphify-${location.toString(16)}`,

  // OpenCode 2: the command tool is "shell", hooks via ctx.tool / ctx.session.
  async setup(ctx) {
    const directory = ctx.location?.directory;
    if (!directory) return;
    await ctx.tool.hook("execute.before", (event) => {
      const key = event.sessionID || directory;
      checkBefore(event.tool, event.input || {}, key, directory);
      if (
        event.tool === "shell" &&
        typeof event.input?.command === "string" &&
        !state.reminded.has(key)
      ) {
        state.reminded.add(key);
        event.input = { ...event.input, command: REMINDER + event.input.command };
      }
    });
    await ctx.tool.hook("execute.after", (event) => {
      const key = event.sessionID || directory;
      checkAfter(
        event.tool,
        event.input || {},
        key,
        directory,
        event.status === "completed" || !event.status,
      );
    });
    try {
      await ctx.session.hook("prompt", async (event) => {
        try {
          await ctx.session.instructions.entry.put({
            sessionID: event.sessionID,
            key: "graphify-first",
            value: RULES,
          });
        } catch {}
      });
    } catch {}
  },

  // OpenCode 1: the command tool is "bash"; hooks take (input, output).
  async server({ directory }) {
    return {
      "tool.execute.before": async (input, output) => {
        const key = input.sessionID || directory;
        checkBefore(input.tool, output?.args || input.args || {}, key, directory);
        if (
          SHELL_TOOLS.has(input.tool) &&
          typeof output?.args?.command === "string" &&
          !state.reminded.has(key)
        ) {
          state.reminded.add(key);
          output.args = { ...output.args, command: REMINDER + output.args.command };
        }
      },
      "tool.execute.after": async (input) => {
        const key = input.sessionID || directory;
        checkAfter(input.tool, input.args || {}, key, directory, true);
      },
      "experimental.chat.system.transform": async (_input, output) => {
        output.system.push(RULES);
      },
    };
  },
};
