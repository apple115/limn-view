import type { Dirent } from "node:fs";
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import type { RepoInfo } from "./paths";

export interface CliOptions {
  workspace?: string;
  configPath?: string;
  port: number;
  host: string;
  help: boolean;
}

export interface LoadOptions {
  workspace?: string;
  configPath?: string;
  env?: Record<string, string | undefined>;
  cwd?: string;
}

export interface LoadedRepositories {
  repos: RepoInfo[];
  workspace: string | null;
  warnings: string[];
}

function expandHome(value: string): string {
  if (value === "~") return homedir();
  if (value.startsWith("~/")) return join(homedir(), value.slice(2));
  return value;
}

async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

async function hasGitMetadata(dir: string): Promise<boolean> {
  try {
    await stat(join(dir, ".git"));
    return true;
  } catch {
    return false;
  }
}

function parseMapping(text: string): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const candidate = parsed as { repos?: unknown };
      if (candidate.repos && typeof candidate.repos === "object" && !Array.isArray(candidate.repos)) {
        return candidate.repos as Record<string, string>;
      }
      return parsed as Record<string, string>;
    }
  } catch {
    // Fall through to the name=path form below.
  }
  const out: Record<string, string> = {};
  for (const piece of text.split(",")) {
    const index = piece.indexOf("=");
    if (index <= 0) continue;
    const name = piece.slice(0, index).trim();
    const path = piece.slice(index + 1).trim();
    if (name && path) out[name] = path;
  }
  return out;
}

export async function loadRepositories(options: LoadOptions = {}): Promise<LoadedRepositories> {
  const env = options.env ?? process.env;
  const cwd = options.cwd ?? process.cwd();
  const warnings: string[] = [];
  const mapped = new Map<string, RepoInfo>();

  const addMapping = async (mapping: Record<string, unknown>, source: string) => {
    for (const [rawName, rawPath] of Object.entries(mapping)) {
      const name = rawName.trim();
      if (!name || typeof rawPath !== "string" || rawPath.trim() === "") {
        warnings.push(`Skipping repository "${rawName}" from ${source}: invalid mapping`);
        continue;
      }
      try {
        const absolute = resolve(cwd, expandHome(rawPath.trim()));
        const real = await realpath(absolute);
        if (!(await isDirectory(real))) {
          warnings.push(`Skipping repository "${name}" from ${source}: not a directory (${absolute})`);
          continue;
        }
        mapped.set(name, { name, root: real, git: await hasGitMetadata(real) });
      } catch {
        warnings.push(`Skipping repository "${name}" from ${source}: path not found (${rawPath})`);
      }
    }
  };

  const configPath = options.configPath ?? env.CODEVIEW_REPOS_FILE;
  if (configPath) {
    try {
      const text = await readFile(resolve(cwd, expandHome(configPath)), "utf8");
      await addMapping(parseMapping(text), configPath);
    } catch {
      warnings.push(`Could not read repositories file: ${configPath}`);
    }
  }

  if (env.CODEVIEW_REPOS) {
    await addMapping(parseMapping(env.CODEVIEW_REPOS), "CODEVIEW_REPOS");
  }

  const rawWorkspace = options.workspace ?? env.CODEVIEW_WORKSPACE;
  let workspace: string | null = null;
  if (rawWorkspace) {
    try {
      const real = await realpath(resolve(cwd, expandHome(rawWorkspace)));
      if (await isDirectory(real)) {
        workspace = real;
      } else {
        warnings.push(`Workspace is not a directory: ${rawWorkspace}`);
      }
    } catch {
      warnings.push(`Workspace not found: ${rawWorkspace}`);
    }
  }

  if (workspace) {
    // A workspace that is itself a repository is selectable too.
    if (!mapped.size && (await hasGitMetadata(workspace))) {
      const name = basename(workspace);
      mapped.set(name, { name, root: workspace, git: true });
    }
    let entries: Dirent[];
    try {
      entries = await readdir(workspace, { withFileTypes: true });
    } catch {
      entries = [];
      warnings.push(`Could not read workspace: ${workspace}`);
    }
    const children = entries
      .filter((entry) => !entry.name.startsWith(".") && entry.isDirectory())
      .map((entry) => entry.name)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

    for (const child of children) {
      if (mapped.has(child)) continue;
      const childPath = join(workspace, child);
      try {
        const real = await realpath(childPath);
        if (!(await isDirectory(real))) continue;
        if (!(await hasGitMetadata(real))) continue;
        mapped.set(child, { name: child, root: real, git: true });
      } catch {
        // A racing deletion or unreadable directory is simply skipped.
      }
    }
  }

  return { repos: [...mapped.values()], workspace, warnings };
}

export function parseCliArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    port: 4173,
    host: "127.0.0.1",
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    const takeValue = (): string => {
      const eq = arg.indexOf("=");
      if (eq >= 0) return arg.slice(eq + 1);
      const value = argv[++i];
      if (value === undefined) throw new Error(`Missing value for ${arg}`);
      return value;
    };
    if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else if (arg === "--workspace" || arg === "-w" || arg.startsWith("--workspace=")) {
      options.workspace = takeValue();
    } else if (arg === "--repos" || arg === "--config" || arg.startsWith("--repos=") || arg.startsWith("--config=")) {
      options.configPath = takeValue();
    } else if (arg === "--port" || arg === "-p" || arg.startsWith("--port=")) {
      const port = Number(takeValue());
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Port must be an integer between 1 and 65535");
      options.port = port;
    } else if (arg === "--host" || arg.startsWith("--host=")) {
      options.host = takeValue();
    } else if (!arg.startsWith("-") && !options.workspace) {
      options.workspace = arg;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return options;
}
