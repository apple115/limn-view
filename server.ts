#!/usr/bin/env bun
import { stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { loadRepositories, parseCliArgs } from "./src/config";
import { getEditorBundle } from "./src/editor-bundle";
import { getBlame, getDiff, getLog } from "./src/git";
import { highlightSource, LIMN_CSS, type HighlightResult } from "./src/highlight";
import { HttpError, RepoStore, type RepoInfo } from "./src/paths";
import { listDirectory, listFiles, searchCode, type SearchMode } from "./src/search";
import { parseLimnDoc } from "./src/doc";

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_BODY_CHARS = MAX_FILE_BYTES * 2 + 64 * 1024;
const CACHE_LIMIT = 80;
const MAX_QUERY_LENGTH = 160;

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join("; ");

const STATIC_FILES: Record<string, { file: string; type: string }> = {
  "/": { file: "index.html", type: "text/html; charset=utf-8" },
  "/index.html": { file: "index.html", type: "text/html; charset=utf-8" },
  "/app.js": { file: "app.js", type: "text/javascript; charset=utf-8" },
  "/doc-render.js": { file: "doc-render.js", type: "text/javascript; charset=utf-8" },
  "/theme-init.js": { file: "theme-init.js", type: "text/javascript; charset=utf-8" },
  "/styles.css": { file: "styles.css", type: "text/css; charset=utf-8" },
  "/favicon.svg": { file: "favicon.svg", type: "image/svg+xml" },
};

export interface AppOptions {
  repos: RepoInfo[];
  projectRoot?: string;
}

interface CachedFile {
  mtimeMs: number;
  size: number;
  payload: {
    repo: string;
    path: string;
    lang: string;
    lineCount: number;
    firstMatch: number | null;
    html: string[];
    size: number;
    mtimeMs: number;
    q: string;
    durationMs?: number;
  };
}

function normalizeQuery(value: string | null): string {
  return (value ?? "").trim().slice(0, MAX_QUERY_LENGTH);
}

function acceptsGzip(req: Request): boolean {
  return (req.headers.get("accept-encoding") ?? "").toLowerCase().includes("gzip");
}

function withSecurityHeaders(headers: Headers): Headers {
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Content-Security-Policy", CSP);
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  return headers;
}

function send(req: Request, body: string | Uint8Array, init: { status?: number; headers?: Record<string, string> } = {}): Response {
  const headers = withSecurityHeaders(new Headers(init.headers));
  const contentType = headers.get("content-type") ?? "";
  const compressible = /^(text\/|application\/(?:json|javascript)|image\/svg\+xml)/i.test(contentType);
  let payload = body as BodyInit;
  if (
    typeof body === "string" &&
    body.length > 1024 &&
    compressible &&
    acceptsGzip(req) &&
    !headers.has("content-encoding")
  ) {
    payload = Bun.gzipSync(new TextEncoder().encode(body));
    headers.set("Content-Encoding", "gzip");
    headers.set("Vary", "Accept-Encoding");
  }
  return new Response(payload as BodyInit, { status: init.status ?? 200, headers });
}

function sendJson(req: Request, data: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return send(req, JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

function methodNotAllowed(req: Request, allow: string): Response {
  return sendJson(req, { error: "Method not allowed", code: "method_not_allowed" }, 405, { Allow: allow });
}

async function readTextFile(abs: string, size: number): Promise<{ text: string; size: number }> {
  if (size > MAX_FILE_BYTES) {
    throw new HttpError(413, `File is too large to preview (limit ${Math.round(MAX_FILE_BYTES / 1024 / 1024)} MB)`, "file_too_large");
  }
  const buffer = await Bun.file(abs).arrayBuffer();
  if (buffer.byteLength > MAX_FILE_BYTES) {
    throw new HttpError(413, `File is too large to preview (limit ${Math.round(MAX_FILE_BYTES / 1024 / 1024)} MB)`, "file_too_large");
  }
  const bytes = new Uint8Array(buffer);
  // UTF-16 and most binary formats contain NUL bytes early; showing them as text is never useful.
  const probe = Math.min(bytes.length, 8192);
  for (let i = 0; i < probe; i++) {
    if (bytes[i] === 0) {
      throw new HttpError(415, "Binary files cannot be previewed", "binary_file");
    }
  }
  return { text: new TextDecoder("utf-8").decode(bytes), size: bytes.byteLength };
}

export function createApp(options: AppOptions): { fetch: (request: Request) => Promise<Response> } {
  const store = new RepoStore(options.repos);
  const projectRoot = options.projectRoot ?? resolve(import.meta.dir);
  const fileCache = new Map<string, CachedFile>();

  function cacheGet(key: string, file: { stat: { mtimeMs: number; size: number } }): CachedFile["payload"] | null {
    const cached = fileCache.get(key);
    if (!cached) return null;
    if (cached.mtimeMs !== file.stat.mtimeMs || cached.size !== file.stat.size) {
      fileCache.delete(key);
      return null;
    }
    // Refresh LRU position.
    fileCache.delete(key);
    fileCache.set(key, cached);
    return cached.payload;
  }

  function cacheSet(key: string, entry: CachedFile): void {
    fileCache.delete(key);
    fileCache.set(key, entry);
    while (fileCache.size > CACHE_LIMIT) {
      const oldest = fileCache.keys().next().value;
      if (oldest === undefined) break;
      fileCache.delete(oldest);
    }
  }

  function invalidateFile(repo: string, path: string): void {
    const prefix = `${repo}\0${path}\0`;
    for (const key of [...fileCache.keys()]) {
      if (key.startsWith(prefix)) fileCache.delete(key);
    }
  }

  async function route(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const pathname = url.pathname;
    const method = req.method.toUpperCase();

    if (pathname === "/limn.css") {
      if (method !== "GET") return methodNotAllowed(req, "GET");
      return send(req, LIMN_CSS, {
        headers: { "Content-Type": "text/css; charset=utf-8", "Cache-Control": "public, max-age=3600" },
      });
    }

    if (pathname === "/assets/editor.js") {
      if (method !== "GET") return methodNotAllowed(req, "GET");
      const bundle = await getEditorBundle(projectRoot);
      if (req.headers.get("if-none-match") === bundle.etag) {
        return new Response(null, { status: 304, headers: withSecurityHeaders(new Headers({ ETag: bundle.etag, "Cache-Control": "no-cache" })) });
      }
      return send(req, bundle.code, {
        headers: {
          "Content-Type": "text/javascript; charset=utf-8",
          "Cache-Control": "no-cache",
          ETag: bundle.etag,
        },
      });
    }

    const staticFile = STATIC_FILES[pathname];
    if (staticFile) {
      if (method !== "GET") return methodNotAllowed(req, "GET");
      const abs = join(projectRoot, "public", staticFile.file);
      try {
        const body = await Bun.file(abs).text();
        return send(req, body, {
          headers: {
            "Content-Type": staticFile.type,
            "Cache-Control": "no-cache",
          },
        });
      } catch {
        throw new HttpError(404, "Asset not found", "not_found");
      }
    }

    if (!pathname.startsWith("/api/")) {
      throw new HttpError(404, "Not found", "not_found");
    }

    if (pathname === "/api/health") {
      if (method !== "GET") return methodNotAllowed(req, "GET");
      return sendJson(req, { ok: true, repos: store.list().length });
    }

    if (pathname === "/api/repos") {
      if (method !== "GET") return methodNotAllowed(req, "GET");
      return sendJson(req, {
        repos: store.list().map((repo) => ({ name: repo.name, git: repo.git })),
      });
    }

    if (pathname === "/api/tree") {
      if (method !== "GET") return methodNotAllowed(req, "GET");
      const repoName = url.searchParams.get("repo") ?? "";
      const repo = store.get(repoName);
      const dir = await store.resolveDir(repoName, url.searchParams.get("path") ?? "");
      const entries = await listDirectory(repo.root, dir.path);
      return sendJson(req, { repo: repo.name, path: dir.path, entries });
    }

    if (pathname === "/api/files") {
      if (method !== "GET") return methodNotAllowed(req, "GET");
      const repo = store.get(url.searchParams.get("repo") ?? "");
      const query = normalizeQuery(url.searchParams.get("q"));
      const limitParam = Number(url.searchParams.get("limit") ?? 4000);
      const limit = Number.isFinite(limitParam) && limitParam > 0 ? limitParam : 4000;
      const result = await listFiles(repo.root, query, limit);
      return sendJson(req, { repo: repo.name, ...result });
    }

    if (pathname === "/api/file") {
      if (method === "GET") {
        const repoName = url.searchParams.get("repo") ?? "";
        const repo = store.get(repoName);
        const file = await store.resolveFile(repoName, url.searchParams.get("path") ?? "");
        const q = normalizeQuery(url.searchParams.get("q"));
        const key = `${repo.name}\0${file.path}\0${q}`;
        const cached = cacheGet(key, file);
        if (cached) return sendJson(req, cached);

        const started = performance.now();
        const { text, size } = await readTextFile(file.abs, file.stat.size);
        const result: HighlightResult = highlightSource(text, { path: file.path, q });
        const payload = {
          repo: repo.name,
          path: file.path,
          lang: result.lang,
          lineCount: result.lineCount,
          firstMatch: result.firstMatch,
          html: result.html,
          size,
          mtimeMs: file.stat.mtimeMs,
          q,
          durationMs: Math.round((performance.now() - started) * 100) / 100,
        };
        cacheSet(key, { mtimeMs: file.stat.mtimeMs, size, payload });
        return sendJson(req, payload);
      }

      if (method === "PUT") {
        const contentType = (req.headers.get("content-type") ?? "").toLowerCase();
        if (!contentType.startsWith("application/json")) {
          throw new HttpError(415, "Expected application/json", "unsupported_media_type");
        }
        const rawBody = await req.text();
        if (rawBody.length > MAX_BODY_CHARS) {
          throw new HttpError(413, "Request body is too large", "file_too_large");
        }
        let body: unknown;
        try {
          body = JSON.parse(rawBody);
        } catch {
          throw new HttpError(400, "Request body is not valid JSON", "bad_json");
        }
        if (!body || typeof body !== "object" || Array.isArray(body)) {
          throw new HttpError(400, "Request body must be an object", "bad_request");
        }
        const payload = body as Record<string, unknown>;
        const repoName = typeof payload.repo === "string" ? payload.repo : "";
        const relPath = typeof payload.path === "string" ? payload.path : "";
        const content = payload.content;
        if (typeof content !== "string") {
          throw new HttpError(400, "content must be a string", "bad_request");
        }
        if (new TextEncoder().encode(content).byteLength > MAX_FILE_BYTES) {
          throw new HttpError(413, `File is too large to save (limit ${Math.round(MAX_FILE_BYTES / 1024 / 1024)} MB)`, "file_too_large");
        }
        const repo = store.get(repoName);
        const file = await store.resolveFile(repoName, relPath);
        if (typeof payload.expectedMtimeMs === "number" && Number.isFinite(payload.expectedMtimeMs) && payload.force !== true) {
          if (Math.abs(file.stat.mtimeMs - payload.expectedMtimeMs) > 1) {
            return sendJson(req, {
              error: "File changed on disk since it was opened. Reload it or save again to overwrite.",
              code: "conflict",
              mtimeMs: file.stat.mtimeMs,
            }, 409);
          }
        }
        await Bun.write(file.abs, content);
        const info = await stat(file.abs);
        invalidateFile(repo.name, file.path);
        return sendJson(req, {
          ok: true,
          repo: repo.name,
          path: file.path,
          size: info.size,
          mtimeMs: info.mtimeMs,
        });
      }

      return methodNotAllowed(req, "GET, PUT");
    }

    if (pathname === "/api/doc") {
      if (method !== "GET") return methodNotAllowed(req, "GET");
      const repoName = url.searchParams.get("repo") ?? "";
      const repo = store.get(repoName);
      const docPath = url.searchParams.get("path") ?? "";
      if (!/\.limn-doc\.json$/i.test(docPath) && !/\.json$/i.test(docPath)) {
        throw new HttpError(400, "Doc path must be a .json file (preset: *.limn-doc.json)", "bad_doc");
      }
      const file = await store.resolveFile(repoName, docPath);
      const { text, size } = await readTextFile(file.abs, file.stat.size);
      let parsed: unknown;
      try { parsed = JSON.parse(text); } catch { throw new HttpError(400, "Doc is not valid JSON", "bad_doc"); }
      return sendJson(req, { repo: repo.name, path: file.path, size, doc: parseLimnDoc(parsed) });
    }

    if (pathname === "/api/raw") {
      if (method !== "GET") return methodNotAllowed(req, "GET");
      const repoName = url.searchParams.get("repo") ?? "";
      const repo = store.get(repoName);
      const file = await store.resolveFile(repoName, url.searchParams.get("path") ?? "");
      const { text, size } = await readTextFile(file.abs, file.stat.size);
      return sendJson(req, {
        repo: repo.name,
        path: file.path,
        content: text,
        size,
        mtimeMs: file.stat.mtimeMs,
      });
    }

    if (pathname === "/api/search") {
      if (method !== "GET") return methodNotAllowed(req, "GET");
      const repoName = url.searchParams.get("repo") ?? "";
      const repo = store.get(repoName);
      const q = url.searchParams.get("q") ?? "";
      const modeParam = url.searchParams.get("mode") ?? "text";
      if (modeParam !== "text" && modeParam !== "defs" && modeParam !== "refs") {
        throw new HttpError(400, "Unknown search mode", "bad_mode");
      }
      const contextParam = url.searchParams.get("path");
      let contextPath: string | undefined;
      if (contextParam) {
        contextPath = (await store.resolveFile(repoName, contextParam)).path;
      }
      const result = await searchCode(repo.root, { q, mode: modeParam as SearchMode, contextPath });
      return sendJson(req, { repo: repo.name, q: q.trim(), ...result });
    }

    if (pathname === "/api/git") {
      if (method !== "GET") return methodNotAllowed(req, "GET");
      const repoName = url.searchParams.get("repo") ?? "";
      const repo = store.get(repoName);
      const view = url.searchParams.get("view") ?? "diff";
      const pathParam = url.searchParams.get("path");
      let relPath: string | undefined;
      if (pathParam) {
        relPath = (await store.resolveFile(repoName, pathParam)).path;
      }

      if (view === "diff") {
        return sendJson(req, { repo: repo.name, view, ...(await getDiff(repo.root, relPath)) });
      }
      if (view === "log") {
        return sendJson(req, { repo: repo.name, view, ...(await getLog(repo.root, relPath)) });
      }
      if (view === "blame") {
        if (!relPath) throw new HttpError(400, "Blame needs a path", "bad_request");
        const lineValue = Number(url.searchParams.get("line") ?? "0");
        if (!Number.isInteger(lineValue) || lineValue < 1) {
          throw new HttpError(400, "Blame needs a positive integer line", "bad_line");
        }
        return sendJson(req, { repo: repo.name, view, ...(await getBlame(repo.root, relPath, lineValue)) });
      }
      throw new HttpError(400, "Unknown git view", "bad_view");
    }

    throw new HttpError(404, "API route not found", "not_found");
  }

  const handle = async (request: Request): Promise<Response> => {
    try {
      return await route(request);
    } catch (error) {
      if (error instanceof HttpError) {
        return sendJson(request, { error: error.message, code: error.code ?? "error" }, error.status);
      }
      console.error("[limn-view] request failed:", error);
      return sendJson(request, { error: "Internal server error", code: "internal_error" }, 500);
    }
  };

  return { fetch: handle };
}

function printHelp(): void {
  console.log(`limn-view — fast multi-repo code reading

Usage:
  bun run server.ts [workspace] [options]

Options:
  -w, --workspace <dir>   Parent directory whose git repositories are scanned
      --repos <file>      JSON file: { "repos": { "name": "/path" } }
  -p, --port <port>       Port to listen on (default: 4173)
      --host <host>       Bind address (default: 127.0.0.1)
  -h, --help              Show this help

Environment:
  CODEVIEW_WORKSPACE      Same as --workspace
  CODEVIEW_REPOS          JSON mapping or comma-separated name=/path pairs
  CODEVIEW_REPOS_FILE     Same as --repos

Examples:
  bun run server.ts --workspace ~/Develop
  CODEVIEW_REPOS='{"docs":"/srv/docs"}' bun run server.ts
  tailscale serve --bg --https=8444 http://127.0.0.1:4173`);
}

async function main(): Promise<void> {
  let cli;
  try {
    cli = parseCliArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`limn-view: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
  if (cli.help) {
    printHelp();
    return;
  }

  const cwd = process.cwd();
  const env = process.env;
  let configPath = cli.configPath ?? env.CODEVIEW_REPOS_FILE;
  if (!configPath) {
    const candidate = join(cwd, "repos.json");
    if (await Bun.file(candidate).exists()) configPath = candidate;
  }
  const workspace = cli.workspace ?? env.CODEVIEW_WORKSPACE ?? (configPath || env.CODEVIEW_REPOS ? undefined : cwd);
  const loaded = await loadRepositories({ workspace, configPath, env, cwd });
  for (const warning of loaded.warnings) console.warn(`limn-view: ${warning}`);

  const app = createApp({ repos: loaded.repos, projectRoot: resolve(import.meta.dir) });
  const server = Bun.serve({
    hostname: cli.host,
    port: cli.port,
    fetch: app.fetch,
    development: false,
  });

  console.log(`limn-view listening on http://${cli.host}:${server.port}`);
  if (loaded.repos.length > 0) {
    console.log(`Repositories (${loaded.repos.length}): ${loaded.repos.map((repo) => repo.name).join(", ")}`);
  } else {
    console.log("No repositories found. Pass --workspace <parent-dir>, --repos <file>, or set CODEVIEW_REPOS.");
  }
  console.log(`Tailscale hint: tailscale serve --bg --https=8444 http://${cli.host}:${server.port}`);

  const stop = () => {
    server.stop(true);
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

if (import.meta.main) {
  main().catch((error) => {
    console.error("limn-view failed to start:", error);
    process.exit(1);
  });
}
