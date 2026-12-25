import { kindName, splitLines, TokenKind, type Token } from "limn-hl";
import { detect } from "limn-hl/detect";
import { all } from "limn-hl/lang";
import { cssVars, cssVarRules } from "limn-hl/render";
import { everforestDark, oneLight, type Theme } from "limn-hl/theme";

export const LIGHT_SYNTAX_THEME: Theme = oneLight;
export const DARK_SYNTAX_THEME: Theme = everforestDark;
/** Kept for compatibility: the default (light) syntax theme. */
export const SYNTAX_THEME = LIGHT_SYNTAX_THEME;

/**
 * Token styles reference --limn-* custom properties (see cssVarRules), and the
 * variables are bound per color scheme on <html data-theme>. The read-only
 * code view therefore switches syntax colors with the UI theme instantly,
 * without refetching or re-highlighting the file.
 */
export const LIMN_CSS = [
  `:root { color-scheme: light; ${cssVars(LIGHT_SYNTAX_THEME, "limn")} }`,
  `:root[data-theme="dark"] { color-scheme: dark; ${cssVars(DARK_SYNTAX_THEME, "limn")} }`,
  cssVarRules("limn"),
].join("\n");

const registry = all();

const EXTENSION_LANGUAGES: Record<string, string> = {
  ts: "ts", mts: "ts", cts: "ts",
  tsx: "tsx",
  js: "js", mjs: "js", cjs: "js",
  jsx: "jsx",
  json: "json", jsonc: "json", json5: "json", webmanifest: "json",
  md: "md", markdown: "md", mdx: "mdx",
  css: "css", scss: "scss", sass: "sass",
  html: "html", htm: "html", xhtml: "html",
  xml: "xml", plist: "xml", xsd: "xml", xsl: "xml",
  svg: "svg", vue: "vue", svelte: "svelte", astro: "astro",
  py: "py", pyi: "py", pyw: "py",
  rb: "rb", rake: "rb", gemspec: "rb",
  go: "go", rs: "rs",
  java: "java", kt: "kt", kts: "kt", scala: "scala", groovy: "groovy",
  cs: "cs", fs: "fsharp", fsx: "fsharp",
  c: "c", h: "c",
  cpp: "cpp", cc: "cpp", cxx: "cpp", hpp: "cpp", hh: "cpp", hxx: "cpp",
  m: "objc", mm: "objcpp",
  swift: "swift", php: "php", lua: "lua", dart: "dart", zig: "zig",
  sh: "bash", bash: "bash", zsh: "bash", fish: "fish",
  ps1: "powershell", psm1: "powershell", bat: "bat", cmd: "bat",
  sql: "sql", yaml: "yaml", yml: "yaml", toml: "toml", ini: "ini", cfg: "ini", conf: "ini",
  nix: "nix", cmake: "cmake", mk: "make", make: "make",
  ex: "elixir", exs: "elixir", erl: "erlang", hs: "haskell", clj: "clojure", elm: "elm",
  r: "r", jl: "julia", proto: "proto", graphql: "graphql", gql: "graphql",
  hcl: "hcl", tf: "hcl", tfvars: "hcl", diff: "diff", patch: "diff",
  tex: "tex", mermaid: "mermaid", mmd: "mermaid", vim: "vim",
  prisma: "prisma", sol: "solidity", http: "http", rs_txt: "plain",
  csv: "plain", tsv: "plain", txt: "plain", log: "log",
  lock: "plain",
};

const FILENAME_LANGUAGES: Record<string, string> = {
  dockerfile: "docker", containerfile: "docker",
  makefile: "make", "gnumakefile": "make",
  "cmakelists.txt": "cmake",
  "cargo.lock": "toml", "go.sum": "plain", "go.mod": "go",
  "cargo.toml": "toml", "pyproject.toml": "toml",
  ".gitignore": "gitignore", ".gitattributes": "gitattributes",
  ".env": "dotenv", ".bashrc": "bash", ".zshrc": "bash", ".bash_profile": "bash",
  justfile: "just", ".editorconfig": "ini", ".npmrc": "ini",
  "package.json": "json", "tsconfig.json": "json",
  "readme": "md", "license": "plain",
};

export const SUPPORTED_EXTENSIONS = EXTENSION_LANGUAGES;

export function resolveLanguage(filePath: string, src: string): string {
  const base = (filePath.split("/").pop() ?? filePath).toLowerCase();
  const byName = FILENAME_LANGUAGES[base];
  if (byName && registry.lookup(byName)) return registry.lookup(byName)!.name;

  const dot = base.lastIndexOf(".");
  const ext = dot > 0 ? base.slice(dot + 1) : base.startsWith(".") ? base.slice(1) : "";
  const byExt = EXTENSION_LANGUAGES[ext];
  if (byExt) {
    const grammar = registry.lookup(byExt);
    if (grammar) return grammar.name;
  }

  // Unknown extension: let limn's offline detector pick a grammar; fall back to plain.
  if (src.length > 0) {
    try {
      const detected = detect(src.length > 8192 ? src.slice(0, 8192) : src);
      const grammar = registry.lookup(detected);
      if (grammar) return grammar.name;
    } catch {
      // ignore detection failures
    }
  }
  return "plain";
}

const MAX_QUERY_LENGTH = 160;
const MAX_MARKS = 2500;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function escapeHtml(value: string): string {
  let out = "";
  let last = 0;
  for (let i = 0; i < value.length; i++) {
    const ch = value.charCodeAt(i);
    let replacement = "";
    if (ch === 38) replacement = "&amp;";
    else if (ch === 60) replacement = "&lt;";
    else if (ch === 62) replacement = "&gt;";
    else continue;
    out += value.slice(last, i) + replacement;
    last = i + 1;
  }
  return last === 0 ? value : out + value.slice(last);
}

export interface HighlightOptions {
  path?: string;
  lang?: string;
  q?: string;
}

export interface HighlightResult {
  html: string[];
  lang: string;
  lineCount: number;
  firstMatch: number | null;
  marks: number;
}

/**
 * Tokenize with limn-hl and render one self-contained, XSS-safe HTML string per line.
 * Query matches are applied to literal source slices before escaping, so marks never
 * break syntax spans and can even span token boundaries.
 */
export function highlightSource(src: string, options: HighlightOptions = {}): HighlightResult {
  const source = src.replace(/\r\n?/g, "\n");
  let lang = "plain";
  if (options.lang) {
    const grammar = registry.lookup(options.lang);
    if (grammar) lang = grammar.name;
  }
  if (lang === "plain" && !options.lang) lang = resolveLanguage(options.path ?? "", source);

  const rawQuery = typeof options.q === "string" ? options.q.trim().slice(0, MAX_QUERY_LENGTH) : "";
  const matcher = rawQuery ? new RegExp(escapeRegExp(rawQuery), "gi") : null;

  let lineStarts: number[] = [0];
  for (let idx = source.indexOf("\n"); idx !== -1; idx = source.indexOf("\n", idx + 1)) {
    lineStarts.push(idx + 1);
  }

  let lines: Token[][] = [[]];
  if (source.length > 0) {
    const tokens = registry.tokenize(source, lang);
    lines = splitLines(source, tokens);
    // splitLines returns one array per newline boundary; duplicate the invariant defensively.
    if (lines.length < lineStarts.length) {
      while (lines.length < lineStarts.length) lines.push([]);
    } else if (lines.length > lineStarts.length) {
      lineStarts = lineStarts.slice(0, lines.length);
      while (lineStarts.length < lines.length) lineStarts.push(source.length);
    }
  } else {
    lineStarts = [0];
    lines = [[]];
  }

  const html: string[] = new Array(lines.length);
  let marks = 0;
  let firstMatch: number | null = null;

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const lineStart = lineStarts[lineIndex]!;
    const lineEnd = lineIndex + 1 < lineStarts.length ? lineStarts[lineIndex + 1]! - 1 : source.length;
    const rawLine = source.slice(lineStart, lineEnd);
    const ranges: Array<[number, number]> = [];

    if (matcher) {
      matcher.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = matcher.exec(rawLine)) !== null) {
        if (match[0].length === 0) {
          matcher.lastIndex += 1;
          continue;
        }
        ranges.push([match.index, match.index + match[0].length]);
        if (ranges.length > 10000) break;
      }
      if (ranges.length > 0 && firstMatch === null) firstMatch = lineIndex + 1;
    }

    const lineTokens = lines[lineIndex] ?? [];
    let cursor = lineStart;
    let out = "";

    const renderRun = (absStart: number, absEnd: number, kind: number): string => {
      const localStart = absStart - lineStart;
      const localEnd = absEnd - lineStart;
      let inner = "";
      let pos = localStart;

      if (ranges.length > 0) {
        for (const [rangeStart, rangeEnd] of ranges) {
          if (rangeEnd <= localStart) continue;
          if (rangeStart >= localEnd) break;
          const segStart = Math.max(rangeStart, localStart);
          const segEnd = Math.min(rangeEnd, localEnd);
          if (segEnd <= pos) continue;
          if (segStart > pos) inner += escapeHtml(rawLine.slice(pos, segStart));
          if (marks < MAX_MARKS) {
            inner += `<mark class="q-hit">${escapeHtml(rawLine.slice(segStart, segEnd))}</mark>`;
            marks += 1;
          } else {
            inner += escapeHtml(rawLine.slice(segStart, segEnd));
          }
          pos = segEnd;
        }
      }
      if (pos < localEnd) inner += escapeHtml(rawLine.slice(pos, localEnd));
      if (kind === TokenKind.Plain) return inner;
      return `<span class="limn-${kindName(kind as TokenKind)}">${inner}</span>`;
    };

    for (const token of lineTokens) {
      const start = Math.max(token.start, lineStart);
      const end = Math.min(token.end, lineEnd);
      if (end <= start) continue;
      if (start > cursor) out += renderRun(cursor, start, TokenKind.Plain);
      out += renderRun(start, end, token.kind);
      cursor = end;
    }
    if (cursor < lineEnd) out += renderRun(cursor, lineEnd, TokenKind.Plain);
    html[lineIndex] = out;
  }

  return { html, lang, lineCount: lines.length, firstMatch, marks };
}
