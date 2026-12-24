// Runs every tests/*.test.ts:  npm test   (or: npm test -- sessions)
//
// The tests call the real functions in convex/ with a small in-memory database
// (fake-convex.ts), so they need no network, no login and touch no real data.
// esbuild comes with Convex and Vite.
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const here = fileURLToPath(new URL(".", import.meta.url));
const root = join(here, "..");
const wanted = process.argv.slice(2);
const files = readdirSync(here).filter(
  (f) => f.endsWith(".test.ts") && (!wanted.length || wanted.some((w) => f.includes(w))),
);
if (!files.length) {
  console.error("No tests found");
  process.exit(1);
}

// Convex's generated code: a function becomes its own definition (so `.handler`
// can be called), and `internal.users.x` an object that knows its name in `$n`.
const generated = {
  server: `const f = (d) => d;
    export { f as action, f as mutation, f as query, f as internalMutation, f as internalQuery, f as internalAction, f as httpAction };`,
  api: `const p = (n = "") => new Proxy({}, { get: (_, k) => (k === "$n" ? n : p(n + "." + String(k))) });
    export const api = p(), internal = p(), components = p();`,
};

const out = mkdtempSync(join(tmpdir(), "mndallan-tests-"));
try {
  await build({
    entryPoints: files.map((f) => join(here, f)),
    outdir: out,
    outExtension: { ".js": ".cjs" },
    bundle: true,
    platform: "node",
    format: "cjs",
    absWorkingDir: root,
    plugins: [{
      name: "convex-generated",
      setup(b) {
        b.onResolve({ filter: /_generated\/(server|api)$/ }, (a) => ({ path: basename(a.path), namespace: "generated" }));
        b.onLoad({ filter: /.*/, namespace: "generated" }, (a) => ({ contents: generated[a.path] }));
      },
    }],
  });
  const codes = await Promise.all(files.map((f) => new Promise((done) => {
    const child = spawn(process.execPath, [join(out, f.replace(/\.ts$/, ".cjs"))], { timeout: 60_000 });
    let text = "";
    child.stdout.on("data", (d) => (text += d));
    child.stderr.on("data", (d) => (text += d));
    child.on("close", (code) => {
      console.log(`${code === 0 ? "✓" : "✗"} ${f.replace(".test.ts", "")}: ${text.trim()}`);
      done(code);
    });
  })));
  process.exitCode = codes.every((code) => code === 0) ? 0 : 1;
} finally {
  rmSync(out, { recursive: true, force: true });
}
