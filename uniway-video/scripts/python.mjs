import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const bundled = path.resolve(path.dirname(process.execPath), "../../python/python.exe");
const python =
  process.env.PYTHON ||
  (existsSync(bundled) ? bundled : process.platform === "win32" ? "python" : "python3");
const [cmd, ...args] = process.argv.slice(2);
if (!["voice", "offline", "review", "mix"].includes(cmd)) throw new Error("Unknown command");
const run = spawnSync(python, ["scripts/" + cmd + ".py", ...args], {
  cwd: root,
  env: { ...process.env, PYTHONUTF8: "1" },
  stdio: "inherit",
});
if (run.error) throw run.error;
process.exitCode = run.status ?? 1;
