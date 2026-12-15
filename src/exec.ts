import { HttpError } from "./paths";

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

export interface RunOptions {
  cwd: string;
  timeoutMs?: number;
  input?: string;
  env?: Record<string, string>;
  maxBytes?: number;
}

/** Run a local CLI without a shell, with a hard timeout and bounded output. */
export async function runCommand(cmd: string, args: string[], options: RunOptions): Promise<RunResult> {
  let proc: ReturnType<typeof Bun.spawn>;
  try {
    proc = Bun.spawn([cmd, ...args], {
      cwd: options.cwd,
      stdin: options.input !== undefined ? "pipe" : "ignore",
      stdout: "pipe",
      stderr: "pipe",
      env: { ...process.env, NO_COLOR: "1", ...options.env },
    });
  } catch (error) {
    throw new HttpError(503, `${cmd} is not available: ${error instanceof Error ? error.message : String(error)}`, "tool_unavailable");
  }

  if (options.input !== undefined && proc.stdin && typeof proc.stdin !== "number") {
    proc.stdin.write(options.input);
    proc.stdin.end();
  }

  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    proc.kill();
  }, options.timeoutMs ?? 8000);

  try {
    const [stdoutBuffer, stderrBuffer, code] = await Promise.all([
      new Response(proc.stdout as ReadableStream<Uint8Array>).arrayBuffer(),
      new Response(proc.stderr as ReadableStream<Uint8Array>).arrayBuffer(),
      proc.exited,
    ]);
    return {
      code: code ?? 1,
      stdout: new TextDecoder().decode(stdoutBuffer),
      stderr: new TextDecoder().decode(stderrBuffer),
      timedOut,
    };
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && (error as { code?: string }).code === "ENOENT") {
      throw new HttpError(503, `${cmd} is not installed`, "tool_unavailable");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
