#!/usr/bin/env node
/**
 * Thin npm launcher for limn-view.
 *
 * npx needs Node to bootstrap this file. The actual server uses Bun-only APIs,
 * so this launcher finds Bun (packaged optional dependency, BUN_BIN, PATH or
 * the standard installer locations) and hands the process over to it. Keeping
 * the launcher in Node makes npx work consistently on macOS, Linux and Windows.
 */
import { spawn } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const isWindows = process.platform === "win32";
const bunExe = isWindows ? "bun.exe" : "bun";
// The official "bun" npm package names its binary bun.exe on every platform.
const packagedBunExe = "bun.exe";
// A package installed with lifecycle scripts disabled keeps a ~450 byte
// placeholder instead of the real ~80 MB executable. Treat it as unusable.
const MIN_BUN_BYTES = 1024 * 1024;

function isUsableBinary(file) {
  try {
    const info = statSync(file);
    return info.isFile() && info.size >= MIN_BUN_BYTES;
  } catch {
    return false;
  }
}

function findPackagedBun() {
  try {
    const pkg = require.resolve("bun/package.json");
    const candidate = join(dirname(pkg), "bin", packagedBunExe);
    return isUsableBinary(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

function findOnPath() {
  const pathValue = process.env.PATH || "";
  const names = isWindows ? ["bun.exe"] : ["bun"];
  for (const rawDir of pathValue.split(delimiter)) {
    const dir = rawDir.trim().replace(/^"|"$/g, "");
    if (!dir) continue;
    for (const name of names) {
      const candidate = join(dir, name);
      if (isUsableBinary(candidate)) return candidate;
    }
  }
  return null;
}

function findStandardInstall() {
  const home = homedir();
  const candidates = [
    process.env.BUN_INSTALL ? join(process.env.BUN_INSTALL, "bin", bunExe) : null,
    join(home, ".bun", "bin", bunExe),
  ];
  if (!isWindows) {
    candidates.push("/opt/homebrew/bin/bun", "/usr/local/bin/bun", "/usr/bin/bun");
  }
  for (const candidate of candidates) {
    if (candidate && isUsableBinary(candidate)) return candidate;
  }
  return null;
}

function findBun() {
  const explicit = (process.env.BUN_BIN || "").trim();
  if (explicit) {
    if (isUsableBinary(explicit) || existsSync(explicit)) return explicit;
    console.error(`limn-view: BUN_BIN is set but not found (${explicit}); searching for Bun elsewhere.`);
  }
  return findPackagedBun() || findOnPath() || findStandardInstall();
}

const bunPath = findBun();
if (!bunPath) {
  console.error(`
limn-view needs the Bun runtime, but no usable Bun was found.

Install Bun in one of these ways:
  curl -fsSL https://bun.sh/install | bash
  brew install oven-sh/bun/bun
  npm install -g bun

Or set BUN_BIN=/absolute/path/to/bun.
If this package was installed with npm scripts disabled, reinstall it with
scripts enabled, or install Bun separately as shown above.
`.trim());
  process.exit(127);
}

const serverPath = fileURLToPath(new URL("../server.ts", import.meta.url));
const child = spawn(bunPath, [serverPath, ...process.argv.slice(2)], {
  cwd: process.cwd(),
  stdio: "inherit",
  env: process.env,
  windowsHide: false,
});

child.on("error", (error) => {
  console.error(`limn-view: could not start Bun (${bunPath}): ${error.message}`);
  process.exitCode = error.code === "ENOENT" ? 127 : 1;
});

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  try {
    process.on(signal, () => {
      if (!child.killed) {
        try {
          child.kill(signal);
        } catch {
          // The child may already have exited.
        }
      }
    });
  } catch {
    // Signals such as SIGHUP are unavailable on some platforms.
  }
}

child.on("exit", (code, signal) => {
  if (signal) {
    const signalCodes = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 };
    process.exitCode = signalCodes[signal] || 1;
  } else {
    process.exitCode = code ?? 1;
  }
});
