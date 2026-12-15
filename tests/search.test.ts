import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listFiles, searchCode } from "../src/search";

let root = "";

beforeAll(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "limn-view-search-")));
  await mkdir(join(root, ".git"), { recursive: true });
  await mkdir(join(root, "src"), { recursive: true });
  await mkdir(join(root, "tests"), { recursive: true });
  await mkdir(join(root, "node_modules", "pkg"), { recursive: true });
  await writeFile(join(root, "src", "calc.ts"), [
    "export function add(a: number, b: number) {",
    "  return a + b;",
    "}",
    "export const total = add(1, 2);",
    "// add comment",
    "",
  ].join("\n"));
  await writeFile(join(root, "src", "other.ts"), "import { add } from \"./calc\";\nexport const alias = add(3, 4);\n");
  await writeFile(join(root, "tests", "calc.test.ts"), "import { add } from \"../src/calc\";\nadd(1, 1);\n");
  await writeFile(join(root, "node_modules", "pkg", "index.js"), "function add() { return 0; }\nadd();\n");
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("fd file listing", () => {
  test("lists files, excludes node_modules/.git and strips leading ./", async () => {
    const result = await listFiles(root, "", 100);
    expect(result.files).toEqual(["src/calc.ts", "src/other.ts", "tests/calc.test.ts"]);
    expect(result.files.every((file) => !file.startsWith("./") && !file.includes("node_modules"))).toBe(true);
  });

  test("filters paths literally with a query", async () => {
    const result = await listFiles(root, "calc", 100);
    expect(result.files).toEqual(["src/calc.ts", "tests/calc.test.ts"]);
  });

  test("reports a small limit as truncated", async () => {
    const result = await listFiles(root, "", 1);
    expect(result.files.length).toBe(1);
    expect(result.truncated).toBe(true);
  });
});

describe("rg code search", () => {
  test("definition search finds declarations and ignores calls, tests and node_modules rank lower", async () => {
    const result = await searchCode(root, { q: "add", mode: "defs", contextPath: "src/calc.ts" });
    expect(result.results.length).toBeGreaterThan(0);
    expect(result.results[0]).toMatchObject({ file: "src/calc.ts", line: 1 });
    expect(result.results.every((hit) => !hit.file.startsWith("node_modules/"))).toBe(true);
    const texts = result.results.map((hit) => hit.text);
    expect(texts.some((text) => text.includes("function add"))).toBe(true);
    expect(texts.some((text) => text.trim() === "return a + b;")).toBe(false);
    expect(result.results.some((hit) => hit.file === "tests/calc.test.ts")).toBe(false);
  });

  test("reference search uses word boundaries, keeps the context file first and ranks calls before the declaration", async () => {
    const result = await searchCode(root, { q: "add", mode: "refs", contextPath: "src/calc.ts" });
    expect(result.results.length).toBeGreaterThan(0);
    expect(result.results[0]).toMatchObject({ file: "src/calc.ts", line: 4 });
    expect(result.results.some((hit) => hit.file === "src/other.ts" && hit.line === 2)).toBe(true);
    expect(result.results.some((hit) => hit.file === "node_modules/pkg/index.js")).toBe(false);
    // "add" must not match inside "address" etc. The fixture has no such token, so verify exact boundary separately.
  });

  test("text search is literal and reports usable locations", async () => {
    const literal = await searchCode(root, { q: "add(", mode: "text" });
    expect(literal.results.map((hit) => `${hit.file}:${hit.line}`)).toContain("src/other.ts:2");
    expect(literal.results.every((hit) => hit.column >= 1 && hit.text.includes("add("))).toBe(true);
    const none = await searchCode(root, { q: "does-not-exist-anywhere", mode: "text" });
    expect(none.results).toEqual([]);
  });

  test("reference search respects word boundaries", async () => {
    await writeFile(join(root, "src", "words.ts"), "const address = 1;\nconst add = 2;\nadd();\n");
    const result = await searchCode(root, { q: "add", mode: "refs" });
    expect(result.results.some((hit) => hit.file === "src/words.ts" && hit.line === 2)).toBe(true);
    expect(result.results.some((hit) => hit.file === "src/words.ts" && hit.line === 1)).toBe(false);
  });

  test("reference ranking puts uses before declarations, including signature annotations", async () => {
    await writeFile(join(root, "src", "reader.ts"), [
      "export class Reader {}",
      "export function read(reader: Reader) { return reader; }",
      "const current = new Reader();",
      "",
    ].join("\n"));
    const result = await searchCode(root, { q: "Reader", mode: "refs", contextPath: "src/reader.ts" });
    const lines = result.results.filter((hit) => hit.file === "src/reader.ts").map((hit) => hit.line);
    // Both the call and the signature annotation are uses; the class declaration comes last.
    expect(lines).toEqual([2, 3, 1]);
  });
});
