import { basicSetup } from "codemirror";
import { indentWithTab } from "@codemirror/commands";
import { Compartment, Prec, type Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { css } from "@codemirror/lang-css";
import { go } from "@codemirror/lang-go";
import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { python } from "@codemirror/lang-python";
import { rust } from "@codemirror/lang-rust";
import { sql } from "@codemirror/lang-sql";
import { yaml } from "@codemirror/lang-yaml";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import { Vim, getCM, vim } from "@replit/codemirror-vim";

export interface MountEditorOptions {
  parent: HTMLElement;
  doc: string;
  path: string;
  /** 1-based line for the cursor when editing starts. */
  initialLine?: number;
  /** 1-based line to align with the top of the editor viewport. */
  initialTopLine?: number;
  /** Return true when the save succeeded; false keeps the dirty state. */
  onSave: (text: string) => Promise<boolean>;
  onDirtyChange?: (dirty: boolean) => void;
  /** Called when the user runs :q / :qa inside Vim. */
  onExit?: () => void;
}

export interface MountedEditor {
  view: EditorView;
  save: () => Promise<boolean>;
  isDirty: () => boolean;
  /** 1-based line containing the primary cursor. */
  getCursorLine: () => number;
  destroy: () => void;
}

interface ActiveHandlers {
  save: () => Promise<boolean>;
  quit: () => void;
}

let activeHandlers: ActiveHandlers | null = null;
let exRegistered = false;

function registerExCommands(): void {
  if (exRegistered) return;
  exRegistered = true;
  Vim.defineEx("write", "w", () => {
    void activeHandlers?.save();
  });
  Vim.defineEx("wq", "wq", () => {
    void activeHandlers?.save().then((ok) => {
      if (ok) activeHandlers?.quit();
    });
  });
  Vim.defineEx("quit", "q", () => activeHandlers?.quit());
  Vim.defineEx("qall", "qa", () => activeHandlers?.quit());
}

function languageFor(filePath: string): Extension {
  const base = (filePath.split("/").pop() ?? "").toLowerCase();
  const dot = base.lastIndexOf(".");
  const ext = dot > 0 ? base.slice(dot + 1) : base;
  switch (ext) {
    case "ts":
    case "mts":
    case "cts":
      return javascript({ typescript: true });
    case "tsx":
      return javascript({ typescript: true, jsx: true });
    case "js":
    case "mjs":
    case "cjs":
      return javascript();
    case "jsx":
      return javascript({ jsx: true });
    case "json":
    case "jsonc":
      return json();
    case "py":
    case "pyi":
      return python();
    case "md":
    case "markdown":
    case "mdx":
      return markdown();
    case "html":
    case "htm":
    case "vue":
    case "svelte":
    case "astro":
      return html();
    case "css":
    case "scss":
    case "sass":
      return css();
    case "rs":
      return rust();
    case "go":
      return go();
    case "sql":
      return sql();
    case "yaml":
    case "yml":
      return yaml();
    default:
      return [];
  }
}

// Token colors reference the same --limn-* variables as the read-only view
// (bound per theme in /limn.css), so editor highlighting tracks the UI
// light/dark mode with no extra palette to maintain.
const paperHighlightStyle = HighlightStyle.define([
  { tag: tags.keyword, color: "var(--limn-kwd)" },
  { tag: tags.string, color: "var(--limn-str)" },
  { tag: tags.number, color: "var(--limn-num)" },
  { tag: tags.comment, color: "var(--limn-cmnt)", fontStyle: "italic" },
  { tag: tags.function(tags.variableName), color: "var(--limn-func)" },
  { tag: tags.definition(tags.variableName), color: "var(--limn-func)" },
  { tag: tags.typeName, color: "var(--limn-type)" },
  { tag: tags.className, color: "var(--limn-type)" },
  { tag: tags.constant(tags.variableName), color: "var(--limn-const)" },
  { tag: tags.bool, color: "var(--limn-const)" },
  { tag: tags.null, color: "var(--limn-const)" },
  { tag: tags.propertyName, color: "var(--limn-prop)" },
  { tag: tags.variableName, color: "var(--limn-var)" },
  { tag: tags.operator, color: "var(--limn-oper)" },
  { tag: tags.punctuation, color: "var(--limn-punct)" },
  { tag: tags.heading, color: "var(--limn-section)", fontWeight: "bold" },
  { tag: tags.link, color: "var(--limn-esc)" },
  { tag: tags.invalid, color: "var(--limn-err)" },
]);

const paperThemeSpec = {
    "&": {
      height: "100%",
      backgroundColor: "var(--paper-raised)",
      color: "var(--ink)",
      fontSize: "var(--code-size)",
    },
    ".cm-scroller": {
      fontFamily: "var(--mono)",
      lineHeight: "var(--code-leading)",
      overflow: "auto",
    },
    ".cm-content": {
      caretColor: "var(--accent-strong)",
      padding: "14px 0",
    },
    ".cm-lineNumbers .cm-gutterElement": {
      padding: "0 12px 0 16px",
      minWidth: "44px",
    },
    ".cm-gutters": {
      backgroundColor: "var(--paper-raised)",
      color: "var(--ink-faint)",
      border: "none",
      borderRight: "1px solid var(--line-soft)",
    },
    ".cm-activeLine": { backgroundColor: "var(--editor-active-line)" },
    ".cm-activeLineGutter": {
      backgroundColor: "var(--editor-active-line)",
      color: "var(--ink-soft)",
    },
    ".cm-selectionBackground, &.cm-focused .cm-selectionBackground, .cm-content ::selection": {
      backgroundColor: "var(--editor-selection) !important",
    },
    ".cm-cursor, .cm-dropCursor": {
      borderLeftColor: "var(--accent-strong)",
      borderLeftWidth: "2px",
    },
    ".cm-vim-panel": {
      backgroundColor: "var(--paper-sunk)",
      borderTop: "1px solid var(--line)",
      color: "var(--ink-soft)",
      fontFamily: "var(--mono)",
      fontSize: "12px",
      padding: "5px 12px",
      minHeight: "28px",
      alignItems: "center",
    },
    ".cm-vim-panel input": {
      color: "var(--ink)",
      backgroundColor: "transparent",
      fontFamily: "var(--mono)",
      fontSize: "12px",
    },
    ".cm-panels": {
      backgroundColor: "var(--paper-sunk)",
      color: "var(--ink)",
      borderColor: "var(--line)",
    },
    ".cm-tooltip": {
      backgroundColor: "var(--paper-raised)",
      border: "1px solid var(--line)",
      color: "var(--ink)",
      boxShadow: "var(--shadow-pop)",
    },
    ".cm-tooltip-autocomplete > ul > li[aria-selected]": {
      backgroundColor: "var(--accent-wash)",
      color: "var(--ink)",
    },
    ".cm-searchMatch": {
      backgroundColor: "var(--mark-q)",
      outline: "1px solid var(--accent)",
    },
    ".cm-searchMatch.cm-searchMatch-selected": {
      backgroundColor: "var(--mark-line)",
    },
    "&.cm-focused": { outline: "none" },
  };

function editorThemeExtensions(dark: boolean): Extension {
  return [EditorView.theme(paperThemeSpec, { dark }), syntaxHighlighting(paperHighlightStyle)];
}

function editorIsDark(): boolean {
  return typeof document !== "undefined" && document.documentElement.dataset.theme === "dark";
}

export function mountEditor(options: MountEditorOptions): MountedEditor {
  registerExCommands();

  let dirty = false;
  let saving = false;

  const setDirty = (next: boolean) => {
    if (dirty === next) return;
    dirty = next;
    options.onDirtyChange?.(dirty);
  };

  // Wrap on narrow screens (the same 980px breakpoint used by the layout),
  // while keeping horizontal scrolling on desktop.
  const narrowScreen = typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(max-width: 980px)")
    : null;
  const themeCompartment = new Compartment();
  const wrapCompartment = new Compartment();
  const wrapExtensions = (): Extension => (narrowScreen?.matches ? EditorView.lineWrapping : []);

  const view = new EditorView({
    doc: options.doc,
    parent: options.parent,
    extensions: [
      vim({ status: true }),
      basicSetup,
      themeCompartment.of(editorThemeExtensions(editorIsDark())),
      wrapCompartment.of(wrapExtensions()),
      languageFor(options.path),
      Prec.highest(
        keymap.of([
          {
            key: "Mod-s",
            preventDefault: true,
            run: () => {
              void save();
              return true;
            },
          },
          {
            key: "Mod-Enter",
            preventDefault: true,
            run: () => {
              void save();
              return true;
            },
          },
        ]),
      ),
      keymap.of([indentWithTab]),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) setDirty(true);
      }),
    ],
  });

  async function save(): Promise<boolean> {
    if (saving) return false;
    saving = true;
    try {
      const ok = await options.onSave(view.state.doc.toString());
      if (ok) setDirty(false);
      return ok;
    } finally {
      saving = false;
    }
  }

  let destroyed = false;
  const onScreenChange = () => {
    if (destroyed) return;
    view.dispatch({ effects: wrapCompartment.reconfigure(wrapExtensions()) });
  };
  narrowScreen?.addEventListener?.("change", onScreenChange);

  // Follow the app theme (toggled from the top bar) while editing.
  let lastDark = editorIsDark();
  const themeObserver =
    typeof MutationObserver !== "undefined" && typeof document !== "undefined"
      ? new MutationObserver(() => {
          if (destroyed) return;
          const dark = editorIsDark();
          if (dark === lastDark) return;
          lastDark = dark;
          view.dispatch({ effects: themeCompartment.reconfigure(editorThemeExtensions(dark)) });
        })
      : null;
  themeObserver?.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  const handlers: ActiveHandlers = {
    save,
    quit: () => options.onExit?.(),
  };
  activeHandlers = handlers;

  const lineCount = view.state.doc.lines;
  const clampLine = (value: number | undefined, fallback: number): number => {
    const n = Number.isFinite(value) ? Math.round(value as number) : fallback;
    return Math.min(lineCount, Math.max(1, n));
  };
  const initialLine = clampLine(options.initialLine, 1);
  const initialTopLine = clampLine(options.initialTopLine, initialLine);
  const cm = getCM(view);
  if (cm) cm.setCursor(initialLine - 1, 0);
  view.dispatch({
    selection: { anchor: view.state.doc.line(initialLine).from },
    effects: EditorView.scrollIntoView(view.state.doc.line(initialTopLine).from, { y: "start" }),
  });
  view.focus();

  return {
    view,
    save,
    isDirty: () => dirty,
    getCursorLine: () => view.state.doc.lineAt(view.state.selection.main.head).number,
    destroy: () => {
      destroyed = true;
      themeObserver?.disconnect();
      narrowScreen?.removeEventListener?.("change", onScreenChange);
      if (activeHandlers === handlers) activeHandlers = null;
      view.destroy();
    },
  };
}
