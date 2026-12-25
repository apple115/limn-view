import { describe, expect, test } from "bun:test";
import { DARK_SYNTAX_THEME, LIGHT_SYNTAX_THEME, LIMN_CSS, resolveLanguage, highlightSource } from "../src/highlight";

function stripTags(html: string): string {
  return html.replace(/<[^>]*>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

describe("language selection", () => {
  test("maps common filenames and extensions to limn grammars", () => {
    expect(resolveLanguage("src/server.ts", "")).toBe("ts");
    expect(resolveLanguage("src/App.tsx", "")).toBe("tsx");
    expect(resolveLanguage("scripts/run.mjs", "")).toBe("js");
    expect(resolveLanguage("Dockerfile", "FROM alpine\n")).toBe("docker");
    expect(resolveLanguage("README.md", "# hello\n")).toBe("md");
    expect(resolveLanguage("Cargo.toml", "[package]\n")).toBe("toml");
    expect(resolveLanguage("deploy.yaml", "a: 1\n")).toBe("yaml");
    expect(resolveLanguage("Makefile", "all:\n\techo hi\n")).toBe("make");
  });
});

describe("syntax theme CSS", () => {
  test("binds light and dark token variables to the data-theme attribute", () => {
    expect(LIGHT_SYNTAX_THEME.scheme).toBe("light");
    expect(DARK_SYNTAX_THEME.scheme).toBe("dark");
    // Token classes resolve through variables so one rendered file serves both modes.
    expect(LIMN_CSS).toContain(".limn-kwd { color: var(--limn-kwd); }");
    expect(LIMN_CSS).toContain(':root[data-theme="dark"]');
    expect(LIMN_CSS).toContain(`--limn-kwd: ${LIGHT_SYNTAX_THEME.tokens[1]}`);
    expect(LIMN_CSS).toContain(`--limn-kwd: ${DARK_SYNTAX_THEME.tokens[1]}`);
    if (LIGHT_SYNTAX_THEME.tokens[1]) {
      expect(LIMN_CSS).not.toContain(`.limn-kwd { color: ${LIGHT_SYNTAX_THEME.tokens[1]}; }`);
    }
  });
});

describe("limn-hl HTML rendering", () => {
  test("renders one safe HTML string per line with syntax classes", () => {
    const src = "export const greet = (name: string) => `hi ${name}`;\n// <script>alert(1)</script>\n";
    const out = highlightSource(src, { path: "src/greet.ts" });
    expect(out.lang).toBe("ts");
    expect(out.lineCount).toBe(3);
    expect(out.html.length).toBe(3);
    expect(out.html.join("\n")).toContain("limn-kwd");
    expect(out.html.join("\n")).toContain("limn-str");
    expect(out.html.join("\n")).not.toContain("<script>");
    expect(out.html[1]).toContain("&lt;script&gt;");
    expect(stripTags(out.html[0]!)).toBe("export const greet = (name: string) => `hi ${name}`;");
  });

  test("handles empty files, missing final newlines and CRLF", () => {
    const empty = highlightSource("", { path: "empty.ts" });
    expect(empty.lineCount).toBe(1);
    expect(empty.html).toEqual([""]);

    const noFinal = highlightSource("const a = 1;\nconst b = 2;", { path: "x.ts" });
    expect(noFinal.lineCount).toBe(2);
    expect(noFinal.html[1]).toContain("limn-num");

    const crlf = highlightSource("const a = 1;\r\nconst b = 2;\r\n", { path: "x.ts" });
    expect(crlf.lineCount).toBe(3);
    expect(stripTags(crlf.html[0]!)).toBe("const a = 1;");
  });

  test("highlights q literally, case-insensitively, without breaking tags or escaping entities", () => {
    const src = "const fooBar = foo + bar;\nconst amp = a && b; // FooBar\n";
    const out = highlightSource(src, { path: "x.ts", q: "foobar" });
    expect(out.html[0]!.match(/<mark class="q-hit">/g)?.length).toBe(1);
    expect(out.html[1]!.match(/<mark class="q-hit">/g)?.length).toBe(1);
    expect(out.firstMatch).toBe(1);
    expect(stripTags(out.html[1]!)).toBe("const amp = a && b; // FooBar");

    const amp = highlightSource(src, { path: "x.ts", q: "&&" });
    expect(amp.html[1]).toContain('<mark class="q-hit">&amp;&amp;</mark>');
    expect(stripTags(amp.html[1]!)).toBe("const amp = a && b; // FooBar");
    expect(amp.firstMatch).toBe(2);
  });

  test("marks query text that spans multiple syntax tokens", () => {
    const out = highlightSource("const value = foo.bar(1);\n", { path: "x.ts", q: "foo.bar" });
    expect(out.html[0]!.match(/<mark class="q-hit">/g)?.length).toBeGreaterThanOrEqual(2);
    expect(stripTags(out.html[0]!)).toBe("const value = foo.bar(1);");
    expect(out.firstMatch).toBe(1);
  });

  test("never injects markup from the query string", () => {
    const evil = `<img src=x onerror=alert(1)> & "`;
    const query = `<img src=x onerror=alert(1)> &`;
    const out = highlightSource(`const x = ${JSON.stringify(evil)};\n`, { path: "x.ts", q: query });
    const joined = out.html.join("\n");
    expect(joined).not.toContain("<img");
    expect(joined).not.toContain("<script");
    expect(stripTags(out.html[0]!)).toContain(JSON.stringify(evil));
    expect(out.marks).toBeGreaterThan(0);
  });
});
