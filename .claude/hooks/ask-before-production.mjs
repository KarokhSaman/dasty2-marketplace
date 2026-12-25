// Runs before every shell command Claude wants to use (.claude/settings.json). If the
// command can change production, you are asked first, whatever else is allowed.
// It doesn't see commands you type in your own terminal.
import { execFileSync } from "node:child_process";

const PROD_CONVEX = /--prod\b|artful-firefly-452/;

function reason(part, cwd) {
  if (/\bconvex(@\S+)?\s+deploy\b/.test(part) && !/--dry-run\b|--help\b/.test(part)) {
    return "This puts Convex functions on PRODUCTION (mndallan.com).";
  }
  if (/\bconvex(@\S+)?\s+(run|import|env\s+(set|remove|unset))\b/.test(part) && PROD_CONVEX.test(part)) {
    return "This changes data or settings on the PRODUCTION backend.";
  }
  if (/\bdeploy:prod\b|\bALLOW_LOCAL_DEPLOY=/.test(part)) return "This deploys the site from this computer. Deploys belong in GitHub.";
  if (/\bwrangler(@\S+)?\s+.*\b(deploy|rollback|delete|put|bulk)\b/.test(part) && /production|marketplace-pro\b/.test(part)) {
    return "This changes the PRODUCTION site on Cloudflare.";
  }
  if (/\bgh\s+workflow\s+run\b/.test(part) && /prod|\bmain\b/.test(part)) return "This starts a PRODUCTION deploy.";
  if (/\bgh\s+pr\s+merge\b/.test(part)) return "Merging into main deploys PRODUCTION.";

  const push = /\bgit\b(?:\s+-\S+(?:\s+[^\s-]\S*)?)*\s+push\b(.*)/.exec(part);
  if (push && !/--dry-run\b/.test(push[1])) {
    const words = push[1].replace(/["']/g, "").split(/\s+/).filter(Boolean);
    const [, ...refs] = words.filter((w) => !w.startsWith("-"));
    const toMain = refs.some((ref) => /^(refs\/heads\/)?main$/.test(ref.replace(/^\+/, "").split(":").at(-1)));
    const all = words.some((w) => w === "--all" || w === "--mirror" || w === "--branches");
    // Without a branch name, git pushes the current one.
    const current = refs.length === 0 || refs.some((ref) => /^\+?HEAD$/.test(ref));
    if (toMain || all || (current && branch(cwd) === "main")) {
      return "A push to main deploys PRODUCTION (mndallan.com) straight away.";
    }
  }
  return null;
}

function branch(cwd) {
  try {
    return execFileSync("git", ["branch", "--show-current"], { cwd, encoding: "utf8" }).trim();
  } catch {
    return "";
  }
}

let input = "";
for await (const chunk of process.stdin) input += chunk;
const { tool_input, cwd } = JSON.parse(input);
const command = (tool_input?.command ?? "").replace(/\\\n/g, " ");
// Switching to main and pushing in one command counts as pushing main.
const switches = /\bgit\s+(checkout|switch)\s+(-\S+\s+)*main\b/.test(command) && /\bgit\s+push\b/.test(command);
const found = switches
  ? "This switches to main and pushes, which deploys PRODUCTION (mndallan.com)."
  : command.split(/[;&|\n]+/).map((part) => reason(part, cwd)).find(Boolean);
if (found) {
  console.log(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "ask",
      permissionDecisionReason: `${found} Only say yes if you asked for this release.`,
    },
  }));
}
