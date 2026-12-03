export interface RunBunScriptOptions {
  cwd?: string;
  args?: string[];
  input?: string;
  env?: Record<string, string | undefined>;
}

export interface RunBunScriptResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export async function runBunScript(
  scriptPath: string,
  options: RunBunScriptOptions = {}
): Promise<RunBunScriptResult> {
  const proc = Bun.spawn(["bun", "run", scriptPath, ...(options.args ?? [])], {
    cwd: options.cwd ?? process.cwd(),
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
    env: buildEnv(options.env),
  });

  if (options.input !== undefined) {
    proc.stdin.write(options.input);
  }
  proc.stdin.end();

  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);

  return {
    exitCode,
    stdout,
    stderr,
  };
}

function buildEnv(overrides: RunBunScriptOptions["env"]): Record<string, string> {
  const env: Record<string, string> = {};

  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === "string") {
      env[key] = value;
    }
  }

  for (const [key, value] of Object.entries(overrides ?? {})) {
    if (typeof value === "string") {
      env[key] = value;
    } else {
      delete env[key];
    }
  }

  return env;
}
