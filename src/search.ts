import { HttpError } from "./paths";
import { runCommand } from "./exec";

export type SearchMode = "text" | "defs" | "refs";

export interface SearchOptions {
  q: string;
  mode: SearchMode;
  contextPath?: string;
  limit?: number;
}

export interface SearchResult {
  file: string;
  line: number;
  column: number;
  text: string;
}

export interface SearchResponse {
  results: SearchResult[];
  truncated: boolean;
  mode: SearchMode;
}

export interface FileListResponse {
  files: string[];
  truncated: boolean;
}

export interface TreeEntry {
  name: string;
  path: string;
  type: "file" | "dir";
}

export const FD_EXCLUDES = [
  ".git",
  "node_modules",
  ".next",
  ".nuxt",
  "dist",
  "build",
  "target",
  "vendor",
  "coverage",
  ".cache",
  ".turbo",
  ".parcel-cache",
  "__pycache__",
  ".venv",
  "venv",
  ".idea",
  ".DS_Store",
];

const MAX_QUERY = 240;
const MAX_SEARCH_RESULTS = 250;

function normalizePath(value: string): string {
  let out = value.replaceAll("\\", "/");
  while (out.startsWith("./")) out = out.slice(2);
  return out;
}

function sortFiles(files: string[], query: string): string[] {
  if (!query) return [...new Set(files)].sort();
  const q = query.toLowerCase();
  const score = (file: string): number => {
    const lower = file.toLowerCase();
    const base = lower.slice(lower.lastIndexOf("/") + 1);
    let s = 0;
    if (base === q) s += 1000;
    else if (base.startsWith(q)) s += 700;
    else if (base.includes(q)) s += 450;
    if (lower.startsWith(q)) s += 200;
    else if (lower.includes(q)) s += 100;
    // Prefer shallower, shorter paths when relevance ties.
    s -= file.split("/").length * 8;
    s -= Math.min(file.length, 200) * 0.05;
    return s;
  };
  return [...new Set(files)].sort((a, b) => score(b) - score(a) || (a < b ? -1 : a > b ? 1 : 0));
}

export async function listFiles(root: string, query = "", limit = 4000): Promise<FileListResponse> {
  const max = Math.max(1, Math.min(10000, Math.floor(limit)));
  const cleanQuery = query.trim().slice(0, 300);
  const args = [
    "--type", "f",
    "--hidden",
    "--color", "never",
    "--print0",
    "--max-results", String(max + 1),
  ];
  for (const pattern of FD_EXCLUDES) args.push("--exclude", pattern);
  if (cleanQuery) args.push("--fixed-strings", "--full-path", "--", cleanQuery);

  const result = await runCommand("fd", args, { cwd: root, timeoutMs: 5000 });
  if (result.code !== 0 && result.code !== 1) {
    throw new HttpError(500, `fd failed: ${result.stderr.trim().slice(0, 300) || `exit ${result.code}`}`, "fd_failed");
  }
  const raw = result.stdout.split("\0").map(normalizePath).filter(Boolean);
  const truncated = raw.length > max;
  return { files: sortFiles(raw.slice(0, max), cleanQuery), truncated };
}

/** List one directory level for the lazy explorer tree. */
export async function listDirectory(root: string, dirPath = ""): Promise<TreeEntry[]> {
  const target = dirPath || ".";
  const args = [
    "--max-depth", "1",
    "--hidden",
    "--color", "never",
    "--print0",
  ];
  // Do not hide sibling files in a directory; only prune common heavy directories.
  for (const pattern of FD_EXCLUDES) args.push("--exclude", pattern);
  args.push("--type", "f", "--type", "d", ".", target);
  const result = await runCommand("fd", args, { cwd: root, timeoutMs: 5000 });
  if (result.code !== 0 && result.code !== 1) {
    throw new HttpError(500, `fd failed: ${result.stderr.trim().slice(0, 300) || `exit ${result.code}`}`, "fd_failed");
  }
  const entries: TreeEntry[] = [];
  for (const segment of result.stdout.split("\0")) {
    if (!segment) continue;
    let rel = normalizePath(segment);
    const isDir = rel.endsWith("/");
    if (isDir) rel = rel.slice(0, -1);
    if (!rel || rel === "." || rel === dirPath) continue;
    const name = rel.slice(rel.lastIndexOf("/") + 1);
    entries.push({ name, path: rel, type: isDir ? "dir" : "file" });
  }
  entries.sort((a, b) => {
    if (a.type !== b.type) return a.type === "dir" ? -1 : 1;
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  });
  return entries;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function symbolWithBoundaries(q: string): string {
  const left = /^[\p{L}\p{N}_]/u.test(q) ? "\\b" : "";
  const right = /[\p{L}\p{N}_]$/u.test(q) ? "\\b" : "";
  return `${left}${escapeRegExp(q)}${right}`;
}

function extensionOf(path: string | undefined): string {
  if (!path) return "";
  const base = (path.split("/").pop() ?? "").toLowerCase();
  if (base === "dockerfile" || base === "containerfile") return "docker";
  if (base === "makefile" || base === "gnumakefile") return "make";
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot + 1) : base.startsWith(".") ? base.slice(1) : "";
}

/**
 * Language-aware declaration patterns. These are intentionally line-anchored:
 * definitions are declarations, not arbitrary call sites. Ranking below demotes
 * matches in tests and keeps same-file hits first.
 */
export function definitionPatterns(q: string, filePath?: string): string[] {
  const s = escapeRegExp(q);
  const b = "\\b";
  const ext = extensionOf(filePath);
  const patterns: string[] = [];

  const generic = `^\\s*(?:(?:export|default|declare|pub(?:\\([^)]*\\))?|public|private|protected|internal|static|final|abstract|async|inline|virtual|override|readonly|sealed|open|data|suspend|extern|unsafe|constexpr|consteval|mutable|register|volatile|synchronized|native|transient|partial)\\s+)*(?:function\\*?|def|fn|func|fun|class|struct|interface|enum|trait|type|const|let|var|val|module|namespace|package|record|object|protocol|actor|union|impl)\\s+${s}${b}`;
  patterns.push(generic);

  if (["ts", "tsx", "js", "jsx", "mjs", "cjs"].includes(ext)) {
    patterns.push(
      `^\\s*(?:(?:public|private|protected|static|readonly|async|get|set|override|abstract|declare|accessor)\\s+)*${s}\\s*(?:<[^>\\n]*>)?\\s*\\([^;\\n]*\\)\\s*(?::[^={\\n;]+)?\\{`,
      `^\\s*(?:(?:public|private|protected|static|readonly|async|override|abstract|declare)\\s+)*${s}\\s*[:=]\\s*(?:async\\s*)?(?:function\\b|\\([^\\n]*\\)\\s*(?::[^=\\n]+)?=>|[A-Za-z_$][\\w$<>\\[\\], ]*=>)`,
      `^\\s*(?:export\\s+)?(?:const|let|var)\\s+${s}\\s*(?::[^=\\n]+)?=`,
    );
  } else if (["py", "pyi"].includes(ext)) {
    patterns.push(
      `^\\s*(?:async\\s+)?def\\s+${s}\\s*\\(`,
      `^\\s*class\\s+${s}${b}`,
      `^${s}\\s*(?::[^=\\n]+)?=`,
    );
  } else if (ext === "go") {
    patterns.push(
      `^\\s*func\\s+(?:\\([^\\n)]*\\)\\s*)?${s}\\s*(?:\\[|\\()`,
      `^\\s*type\\s+${s}${b}`,
      `^\\s*(?:var|const)\\s+${s}${b}`,
    );
  } else if (ext === "rs") {
    patterns.push(
      `^\\s*(?:pub(?:\\([^)]*\\))?\\s+)?(?:default\\s+)?(?:async\\s+)?(?:unsafe\\s+)?(?:const\\s+)?(?:extern\\s+"[^"]*"\\s+)?fn\\s+${s}${b}`,
      `^\\s*(?:pub(?:\\([^)]*\\))?\\s+)?(?:struct|enum|trait|type|const|static|mod|macro_rules!)\\s+${s}${b}`,
      `^\\s*impl(?:<[^>]*>)?\\s+(?:[\\w:<>]+\\s+for\\s+)?${s}${b}`,
    );
  } else if (["c", "h", "cpp", "cc", "cxx", "hpp", "hh", "objc", "objcpp"].includes(ext)) {
    patterns.push(
      `^\\s*(?:(?:static|inline|extern|const|unsigned|signed|volatile|virtual|explicit|friend|constexpr|consteval|mutable|register|auto)\\s+)*(?:struct|class|enum|union|namespace|typedef|using)\\b[^\\n]*\\b${s}${b}`,
      `^\\s*(?:(?:static|inline|extern|const|unsigned|signed|volatile|virtual|explicit|friend|constexpr|consteval|mutable|register|auto)\\s+)*[A-Za-z_][\\w:<>,*&\\[\\]]*\\s+(?:[A-Za-z_]\\w*::)*${s}\\s*\\([^;\\n]*\\)\\s*(?:const\\s*)?(?:noexcept\\s*)?(?:\\{|$)`,
      `^\\s*#\\s*define\\s+${s}${b}`,
    );
  } else if (["java", "kt", "kts", "scala", "groovy", "cs"].includes(ext)) {
    patterns.push(
      `^\\s*(?:(?:public|private|protected|static|final|abstract|synchronized|native|transient|volatile|strictfp|default|sealed|non-sealed|data|open|override|suspend|inline|operator|internal|async|partial|readonly|unsafe|extern|new|const|virtual)\\s+)*(?:class|interface|enum|record|object|struct|fun|val|var|typealias|const|namespace)\\s+${s}${b}`,
      `^\\s*(?:(?:public|private|protected|static|final|abstract|synchronized|native|override|suspend|inline|internal|virtual|async|partial|unsafe|new|open|operator)\\s+)*(?:<[^>\\n]+>\\s*)?[A-Za-z_][\\w<>\\[\\],.?]*\\s+${s}\\s*\\([^;\\n]*\\)\\s*(?:throws[^\\n{]+)?(?:\\{|:)`,
      `^\\s*(?:(?:public|private|protected|internal|open|override|suspend|inline|operator)\\s+)*fun\\s+(?:<[^>]*>\\s*)?(?:[\\w.]+\\.)?${s}\\s*\\(`,
    );
  } else if (ext === "swift") {
    patterns.push(
      `^\\s*(?:(?:public|private|fileprivate|internal|open|final|static|class|override|mutating|nonmutating|convenience|required|async|lazy|weak|unowned)\\s+)*(?:func|class|struct|enum|protocol|typealias|let|var|actor)\\s+${s}${b}`,
      `^\\s*(?:(?:public|private|fileprivate|internal|open|final|static|class|override|mutating|async)\\s+)*func\\s+${s}\\s*(?:<[^>]*>)?\\s*\\(`,
    );
  } else if (ext === "rb") {
    patterns.push(
      `^\\s*def\\s+(?:self\\.)?${s}${b}`,
      `^\\s*(?:class|module)\\s+${s}${b}`,
      `^\\s*${s}\\s*=`,
    );
  } else if (ext === "php") {
    patterns.push(
      `^\\s*(?:(?:public|private|protected|static|final|abstract|readonly)\\s+)*(?:function\\s+&?${s}\\s*\\(|(?:class|interface|trait|enum)\\s+${s}${b}|const\\s+${s}${b})`,
    );
  } else if (["sh", "bash", "zsh", "fish"].includes(ext) || !ext) {
    patterns.push(
      `^\\s*(?:function\\s+)?${s}\\s*\\(\\)\\s*\\{?`,
      `^\\s*function\\s+${s}${b}`,
      `^\\s*(?:export\\s+)?${s}=`,
    );
  }

  // Common value bindings for languages without a dedicated branch above.
  patterns.push(`^\\s*(?:(?:export|pub|public|private|protected|static|final|readonly|const|let|var)\\s+)+${s}${b}`);
  return [...new Set(patterns)];
}

interface RgEvent {
  type?: string;
  data?: {
    path?: { text?: string };
    lines?: { text?: string };
    line_number?: number;
    submatches?: Array<{ start?: number }>;
  };
}

function parseRgEvent(line: string): SearchResult | null {
  if (!line.startsWith("{")) return null;
  let event: RgEvent;
  try {
    event = JSON.parse(line) as RgEvent;
  } catch {
    return null;
  }
  if (event.type !== "match" || !event.data) return null;
  const data = event.data;
  const file = normalizePath(data.path?.text ?? "");
  const lineNumber = data.line_number;
  if (!file || typeof lineNumber !== "number") return null;
  const text = (data.lines?.text ?? "").replace(/\r?\n$/, "");
  const first = data.submatches?.[0];
  return {
    file,
    line: lineNumber,
    column: typeof first?.start === "number" ? first.start + 1 : 1,
    text,
  };
}

async function runRg(root: string, args: string[], limit: number): Promise<{ results: SearchResult[]; truncated: boolean }> {
  let proc: ReturnType<typeof Bun.spawn>;
  try {
    proc = Bun.spawn(["rg", "--no-config", ...args], {
      cwd: root,
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
      env: { ...process.env, NO_COLOR: "1", CLICOLOR: "0" },
    });
  } catch (error) {
    throw new HttpError(503, `rg is not available: ${error instanceof Error ? error.message : String(error)}`, "tool_unavailable");
  }

  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    proc.kill();
  }, 8000);

  const stderrPromise = new Response(proc.stderr as ReadableStream<Uint8Array>).text();
  const reader = (proc.stdout as ReadableStream<Uint8Array>).getReader();
  const decoder = new TextDecoder();
  const results: SearchResult[] = [];
  let truncated = false;
  let buffer = "";

  const consumeLine = (line: string): boolean => {
    const hit = parseRgEvent(line);
    if (!hit) return false;
    results.push(hit);
    if (results.length >= limit) {
      truncated = true;
      return true;
    }
    return false;
  };

  try {
    outer: while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newline = buffer.indexOf("\n");
      while (newline >= 0) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        if (consumeLine(line)) break outer;
        newline = buffer.indexOf("\n");
      }
    }
    if (!truncated) {
      buffer += decoder.decode();
      if (buffer.trim()) consumeLine(buffer);
    }
  } catch (error) {
    if (!(error && typeof error === "object" && "code" in error)) throw error;
  } finally {
    clearTimeout(timer);
    if (truncated) {
      try {
        await reader.cancel();
      } catch {
        // stream already closed
      }
      proc.kill();
    } else {
      try {
        await reader.cancel();
      } catch {
        // stream already closed
      }
    }
  }

  let code: number;
  try {
    code = await proc.exited;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("ENOENT")) throw new HttpError(503, "rg is not installed", "tool_unavailable");
    throw error;
  }
  const stderr = await stderrPromise;

  if (code > 1 && results.length === 0 && !truncated) {
    if (timedOut) throw new HttpError(504, "rg search timed out", "timeout");
    throw new HttpError(500, `rg failed: ${stderr.trim().slice(0, 400) || `exit ${code}`}`, "rg_failed");
  }
  return { results: results.slice(0, limit), truncated };
}

function looksLikeDefinition(text: string, q: string): boolean {
  const s = escapeRegExp(q);
  const modifiers = "(?:(?:export|default|declare|pub|public|private|protected|internal|static|final|abstract|async|inline|virtual|override|readonly|synchronized|native|transient|unsafe|open|sealed|data)\\s+)*";
  // The declaration keyword must introduce the symbol itself, not merely share
  // a line with it (e.g. `def describe(x: Reading)` is a use of Reading).
  const declaration = new RegExp(
    `^\\s*${modifiers}(?:function\\*?|def|fn|func|fun|class|struct|interface|enum|trait|type|const|let|var|val|module|namespace|package|record|object|protocol|actor|union|impl|typedef|using)\\s+${s}(?=$|[\\s(<:{=;,\\]])`,
  );
  if (declaration.test(text)) return true;
  const method = new RegExp(
    `^\\s*(?:(?:public|private|protected|static|readonly|async|override|abstract|open|internal|virtual|final|get|set|default)\\s+)*${s}\\s*(?:<[^>]*>)?\\s*\\([^;\\n]*\\)\\s*(?::[^={\\n;]+)?\\{`,
  );
  return method.test(text);
}

function isTestPath(file: string): boolean {
  return /(^|\/)(?:__tests__|tests?|spec|specs)(\/|$)|\.(?:test|spec)\.[^/]+$/i.test(file);
}

function commonDirDepth(a: string, b: string): number {
  const as = a.split("/").slice(0, -1);
  const bs = b.split("/").slice(0, -1);
  let n = 0;
  while (n < as.length && n < bs.length && as[n] === bs[n]) n++;
  return n;
}

function rankResults(results: SearchResult[], q: string, mode: SearchMode, contextPath?: string): SearchResult[] {
  const contextDir = contextPath ?? "";
  const decorated = results.map((hit, index) => {
    const sameFile = contextPath !== undefined && hit.file === contextPath;
    const defLike = mode === "refs" ? looksLikeDefinition(hit.text, q) : false;
    const test = isTestPath(hit.file);
    const closeness = contextPath ? commonDirDepth(hit.file, contextDir) : 0;
    const depth = hit.file.split("/").length;
    return { hit, index, sameFile, defLike, test, closeness, depth };
  });

  decorated.sort((a, b) => {
    if (a.sameFile !== b.sameFile) return a.sameFile ? -1 : 1;
    if (mode === "defs" && a.test !== b.test) return a.test ? 1 : -1;
    if (mode === "refs" && a.defLike !== b.defLike) return a.defLike ? 1 : -1;
    if (contextPath && a.closeness !== b.closeness) return b.closeness - a.closeness;
    const aTestPenalty = mode !== "defs" && a.test ? 1 : 0;
    const bTestPenalty = mode !== "defs" && b.test ? 1 : 0;
    if (aTestPenalty !== bTestPenalty) return aTestPenalty - bTestPenalty;
    if (a.depth !== b.depth) return a.depth - b.depth;
    if (a.hit.file.length !== b.hit.file.length) return a.hit.file.length - b.hit.file.length;
    if (a.hit.file !== b.hit.file) return a.hit.file < b.hit.file ? -1 : 1;
    if (a.hit.line !== b.hit.line) return a.hit.line - b.hit.line;
    return a.index - b.index;
  });
  return decorated.map((entry) => entry.hit);
}

export async function searchCode(root: string, options: SearchOptions): Promise<SearchResponse> {
  const q = options.q.trim();
  if (!q) throw new HttpError(400, "Missing search query", "bad_query");
  if (q.length > MAX_QUERY) throw new HttpError(400, "Search query is too long", "bad_query");
  const mode = options.mode;
  if (mode !== "text" && mode !== "defs" && mode !== "refs") {
    throw new HttpError(400, "Unknown search mode", "bad_mode");
  }
  const limit = Math.max(1, Math.min(MAX_SEARCH_RESULTS, Math.floor(options.limit ?? 150)));

  const args: string[] = [
    "--json",
    "--color", "never",
    "--no-heading",
    "--line-number",
    "--column",
    "--max-count", "5",
    "--max-columns", "360",
    "--max-columns-preview",
  ];
  for (const dir of FD_EXCLUDES) {
    args.push("--glob", `!**/${dir}/**`);
    if (!dir.startsWith(".")) args.push("--glob", `!${dir}/**`);
    else args.push("--glob", `!${dir}/**`);
  }

  if (mode === "text") {
    args.push("--smart-case", "--fixed-strings", "-e", q);
  } else if (mode === "refs") {
    args.push("-e", symbolWithBoundaries(q));
  } else {
    const patterns = definitionPatterns(q, options.contextPath);
    for (const pattern of patterns) args.push("-e", pattern);
  }

  const { results, truncated } = await runRg(root, args, limit);
  return {
    results: rankResults(results, q, mode, options.contextPath),
    truncated: truncated || results.length >= limit,
    mode,
  };
}

/** Lightweight helper for the file header: current branch from git. */
export async function getBranch(root: string): Promise<string | null> {
  const result = await runCommand("git", ["symbolic-ref", "--short", "-q", "HEAD"], { cwd: root, timeoutMs: 1500 });
  return result.code === 0 ? result.stdout.trim() || null : null;
}
