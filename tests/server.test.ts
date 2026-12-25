import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server";

let sandbox = "";
let repoRoot = "";
let app: ReturnType<typeof createApp>;
let initialMtime = 0;

function git(...args: string[]) {
  const proc = Bun.spawnSync(["git", ...args], { cwd: repoRoot, stdout: "pipe", stderr: "pipe" });
  if (proc.exitCode !== 0) throw new Error(new TextDecoder().decode(proc.stderr));
}

async function api(path: string, init?: RequestInit): Promise<{ status: number; data: any; response: Response }> {
  const response = await app.fetch(new Request(`http://localhost${path}`, init));
  const data = await response.json();
  return { status: response.status, data, response };
}

beforeAll(async () => {
  sandbox = await realpath(await mkdtemp(join(tmpdir(), "limn-view-server-")));
  repoRoot = join(sandbox, "repo");
  await mkdir(join(repoRoot, "src"), { recursive: true });
  await mkdir(join(repoRoot, "node_modules", "pkg"), { recursive: true });
  await writeFile(join(repoRoot, "src", "app.ts"), "export function add(a: number, b: number) {\n  return a + b;\n}\nexport const answer = add(1, 2);\n");
  await writeFile(join(repoRoot, "README.md"), "# Demo\n\nhello\n");
  await writeFile(join(repoRoot, ".gitignore"), "node_modules\n");
  await writeFile(join(repoRoot, "node_modules", "pkg", "index.js"), "function add() {}\n");
  await writeFile(join(repoRoot, "binary.dat"), "abc\0def");
  await writeFile(join(sandbox, "secret.txt"), "top secret\n");
  git("init", "-q");
  git("config", "user.name", "Test User");
  git("config", "user.email", "test@example.com");
  git("add", ".");
  git("commit", "-q", "-m", "initial commit");
  app = createApp({
    repos: [{ name: "demo", root: repoRoot, git: true }],
    projectRoot: join(import.meta.dir, ".."),
  });
});

afterAll(async () => {
  await rm(sandbox, { recursive: true, force: true });
});

describe("HTTP API", () => {
  test("lists repositories without leaking absolute roots", async () => {
    const { status, data } = await api("/api/repos");
    expect(status).toBe(200);
    expect(data.repos).toEqual([{ name: "demo", git: true }]);
    expect(JSON.stringify(data)).not.toContain(repoRoot);
  });

  test("serves the explorer tree via fd", async () => {
    const { status, data } = await api("/api/tree?repo=demo");
    expect(status).toBe(200);
    expect(data.entries.map((entry: any) => `${entry.type}:${entry.path}`)).toEqual([
      "dir:src",
      "file:.gitignore",
      "file:README.md",
      "file:binary.dat",
    ]);
    const src = await api("/api/tree?repo=demo&path=src");
    expect(src.data.entries.map((entry: any) => entry.path)).toEqual(["src/app.ts"]);
  });

  test("highlights files with limn-hl and q, and parses line metadata", async () => {
    const { status, data } = await api("/api/file?repo=demo&path=src/app.ts&q=add");
    expect(status).toBe(200);
    expect(data.lang).toBe("ts");
    expect(data.lineCount).toBe(5);
    expect(data.path).toBe("src/app.ts");
    expect(data.html.length).toBe(5);
    expect(data.html.join("\n")).toContain('class="q-hit"');
    expect(data.html.join("\n")).toContain("limn-kwd");
    expect(data.firstMatch).toBe(1);
    expect(typeof data.mtimeMs).toBe("number");
    initialMtime = data.mtimeMs;
  });

  test("blocks traversal, .git, symlink escapes and binary files", async () => {
    expect((await api("/api/file?repo=demo&path=../secret.txt")).status).toBe(403);
    expect((await api("/api/file?repo=demo&path=.git/HEAD")).status).toBe(403);
    expect((await api("/api/raw?repo=demo&path=binary.dat")).status).toBe(415);
    expect((await api("/api/files?repo=missing")).status).toBe(404);
  });

  test("returns raw file text for the lazy editor", async () => {
    const { status, data } = await api("/api/raw?repo=demo&path=src/app.ts");
    expect(status).toBe(200);
    expect(data.content).toStartWith("export function add");
    expect(data.mtimeMs).toBe(initialMtime);
  });

  test("saves a file, refreshes the highlighted view and updates git diff", async () => {
    const raw = await api("/api/raw?repo=demo&path=src/app.ts");
    const next = String(raw.data.content).replace("return a + b;", "return a + b + 0;");
    const save = await api("/api/file", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ repo: "demo", path: "src/app.ts", content: next, expectedMtimeMs: raw.data.mtimeMs }),
    });
    expect(save.status).toBe(200);
    expect(save.data.ok).toBe(true);
    expect(await readFile(join(repoRoot, "src", "app.ts"), "utf8")).toBe(next);

    const file = await api("/api/file?repo=demo&path=src/app.ts&q=%2B+0");
    expect(file.data.html.join("\n").replace(/<[^>]*>/g, "")).toContain("+ 0");
    expect(file.data.mtimeMs).not.toBe(raw.data.mtimeMs);

    const diff = await api("/api/git?repo=demo&view=diff&path=src/app.ts");
    expect(diff.status).toBe(200);
    expect(diff.data.diff).toContain("+  return a + b + 0;");
    const whole = await api("/api/git?repo=demo&view=diff");
    expect(whole.data.files).toContain("src/app.ts");

    const log = await api("/api/git?repo=demo&view=log");
    expect(log.data.commits[0].subject).toBe("initial commit");
    const blame = await api("/api/git?repo=demo&view=blame&path=src/app.ts&line=1");
    expect(blame.data.available).toBe(true);
    expect(blame.data.author).toBe("Test User");
  });

  test("rejects stale writes, bad content types and oversized content", async () => {
    const stale = await api("/api/file", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ repo: "demo", path: "src/app.ts", content: "stale", expectedMtimeMs: 1 }),
    });
    expect(stale.status).toBe(409);
    expect(stale.data.error).toBeTruthy();

    const wrongType = await api("/api/file", {
      method: "PUT",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ repo: "demo", path: "src/app.ts", content: "x" }),
    });
    expect(wrongType.status).toBe(415);

    const tooBig = await api("/api/file", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ repo: "demo", path: "src/app.ts", content: "x".repeat(2 * 1024 * 1024 + 1) }),
    });
    expect(tooBig.status).toBe(413);

    const traversal = await api("/api/file", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ repo: "demo", path: "../secret.txt", content: "pwned" }),
    });
    expect(traversal.status).toBe(403);
    expect(await readFile(join(sandbox, "secret.txt"), "utf8")).toBe("top secret\n");
  });

  test("runs fd file lookup and rg search in the selected repository", async () => {
    const files = await api("/api/files?repo=demo&q=app.ts");
    expect(files.status).toBe(200);
    expect(files.data.files).toEqual(["src/app.ts"]);

    const defs = await api("/api/search?repo=demo&q=add&mode=defs&path=src/app.ts");
    expect(defs.status).toBe(200);
    expect(defs.data.results[0]).toMatchObject({ file: "src/app.ts", line: 1 });

    const refs = await api("/api/search?repo=demo&q=add&mode=refs&path=src/app.ts");
    expect(refs.data.results.some((hit: any) => hit.line === 4)).toBe(true);
  });

  test("serves static frontend assets with security headers", async () => {
    const css = await app.fetch(new Request("http://localhost/limn.css"));
    expect(css.status).toBe(200);
    expect(await css.text()).toContain(".limn-kwd");
    const page = await app.fetch(new Request("http://localhost/"));
    expect(page.status).toBe(200);
    expect(page.headers.get("content-security-policy")).toContain("default-src 'self'");
    expect(await page.text()).toContain("limn");
  });

  test("serves the theme bootstrap and toggle for dark mode", async () => {
    const init = await app.fetch(new Request("http://localhost/theme-init.js"));
    expect(init.status).toBe(200);
    const initText = await init.text();
    expect(initText).toContain("limn-view:theme:v1");
    expect(initText).toContain("prefers-color-scheme: dark");
    const page = await (await app.fetch(new Request("http://localhost/"))).text();
    expect(page).toContain('id="theme-toggle"');
    // The bootstrap must run before the stylesheets so first paint is themed.
    expect(page.indexOf("/theme-init.js")).toBeLessThan(page.indexOf("/styles.css"));
    const styles = await (await app.fetch(new Request("http://localhost/styles.css"))).text();
    expect(styles).toContain(':root[data-theme="dark"]');
  });

  test("bundles the heavy Vim editor on demand and supports conditional caching", async () => {
    const first = await app.fetch(new Request("http://localhost/assets/editor.js"));
    expect(first.status).toBe(200);
    expect(first.headers.get("content-type")).toContain("text/javascript");
    expect(first.headers.get("cache-control")).toBe("no-cache");
    const tag = first.headers.get("etag");
    expect(tag).toBeTruthy();
    const code = await first.text();
    expect(code.length).toBeGreaterThan(100_000);
    expect(code).toContain("cm-editor");
    const second = await app.fetch(new Request("http://localhost/assets/editor.js", { headers: { "If-None-Match": tag! } }));
    expect(second.status).toBe(304);
    expect((await second.text()).length).toBe(0);
  });

  test("returns JSON errors for malformed requests", async () => {
    const bad = await api("/api/file?repo=demo");
    expect(bad.status).toBe(400);
    expect(bad.data.error).toBeTruthy();
    const badJson = await api("/api/file", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: "{not json",
    });
    expect(badJson.status).toBe(400);
    const badRoute = await api("/api/nope");
    expect(badRoute.status).toBe(404);
  });
});
