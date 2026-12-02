// Runs Vitest from a normalised working directory.
//
// On Windows, a shell whose current directory uses a lower-case drive letter (e.g. "a:\project") makes
// Vitest load its own runtime twice under two different path spellings, which breaks every test with
// "Cannot read properties of undefined (reading 'config')". Re-spawning with an upper-case drive letter
// avoids it. On other platforms this is a transparent pass-through.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";

const cwd = process.cwd().replace(/^[a-z]:/, (drive) => drive.toUpperCase());
const require = createRequire(path.join(cwd, "package.json"));
const vitestCli = path.join(path.dirname(require.resolve("vitest/package.json")), "vitest.mjs");

const result = spawnSync(process.execPath, [vitestCli, ...process.argv.slice(2)], { cwd, stdio: "inherit" });
process.exit(result.status ?? 1);
