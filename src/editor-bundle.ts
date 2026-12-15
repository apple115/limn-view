import { join } from "node:path";

export interface EditorBundle {
  code: string;
  etag: string;
}

let cached: EditorBundle | null = null;
let pending: Promise<EditorBundle> | null = null;

/**
 * Bundle CodeMirror + Vim only when the browser asks for edit mode.
 * Nothing is written to disk; the bundle lives in memory for the server's lifetime.
 */
export async function getEditorBundle(projectRoot: string): Promise<EditorBundle> {
  if (cached) return cached;
  if (!pending) {
    pending = (async () => {
      const entry = join(projectRoot, "src", "editor.ts");
      let build: Awaited<ReturnType<typeof Bun.build>>;
      try {
        build = await Bun.build({
          entrypoints: [entry],
          target: "browser",
          format: "esm",
          minify: true,
          sourcemap: "none",
          define: { "process.env.NODE_ENV": '"production"' },
        });
      } catch (error) {
        throw new Error(`Could not bundle the editor: ${error instanceof Error ? error.message : String(error)}`);
      }
      if (!build.success || !build.outputs[0]) {
        const details = build.logs.map((log) => log.message).join("; ");
        throw new Error(`Could not bundle the editor: ${details || "unknown build error"}`);
      }
      const code = await build.outputs[0].text();
      const hash = Bun.hash(code).toString(36);
      return { code, etag: `"lv-${hash}"` } satisfies EditorBundle;
    })();
  }
  try {
    cached = await pending;
    return cached;
  } catch (error) {
    pending = null;
    throw error;
  }
}
