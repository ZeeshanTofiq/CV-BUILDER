const { readFileSync } = require("node:fs");

// Inspect tool input only. The guard never opens paths named by a tool call.
const { tool_name: tool, tool_input: input } = JSON.parse(readFileSync(0, "utf8"));
const command = input?.command;
const envPath = /(?:^|[\s"'=/])\.env(?!\.example(?=$|[\s"';|&)>]))(?:\.[\w-]+)*(?=$|[\s"';|&)>])/;
const testPath = /\.(?:test|spec)\.[cm]?[jt]sx?$|(?:^|\/)(?:__tests__|__mocks__|tests?|e2e|cypress)(?:\/|$)/;

function deny(message) {
  console.error(message);
  process.exit(2);
}

if (typeof command !== "string") deny("Expected a command in the Codex hook input.");

if (tool === "apply_patch") {
  for (const [, path] of command.matchAll(/^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/gm)) {
    if (envPath.test(path.trim())) deny("Use .env.example for environment documentation.");
    if (testPath.test(path.trim())) deny("Only edit test files when the user asks. The guard blocks test paths in patches.");
  }
}

if (tool === "Bash") {
  if (envPath.test(command) || /(?:^|[\s/;&|])printenv\b/.test(command)) {
    deny("Use .env.example for environment documentation. Keep live credentials out of tool output.");
  }

  if (!/^ALLOW=1\s/.test(command)) {
    const gitWrite = /\bgit\s+(?:(?:-C|-c|--git-dir|--work-tree)\s+(?:"[^"]*"|\S+)\s+|--[\w=-]+\s+)*(?:(?:branch|config|remote)\s+(?!-avv?\b|--list\b|--show-current\b|--get\b|-v\b)[^\s;&|]+|(?:add|am|apply|checkout|cherry-pick|clean|commit|fetch|gc|init|merge|mv|pull|push|rebase|reset|restore|revert|rm|stash|switch|tag|update-ref|worktree)\b)/;
    const buildOrDeploy = /\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:build|preview|deploy)\b|\bvite\s+build\b|\bvercel\b[^\n;&|]*(?:\bbuild\b|\bdeploy\b|--prod\b)|(?:^|[;&|]\s*|\n)\s*(?:npx\s+)?vercel\s*(?:$|[;&|])/;
    const testRun = /\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?test\b|\b(?:vitest|jest|playwright|cypress|mocha)\b/;

    if (gitWrite.test(command)) deny("Git writes require an explicit user request and an ALLOW=1 prefix.");
    if (buildOrDeploy.test(command) || testRun.test(command)) {
      deny("Use npm run lint. Builds, deploys, and test runs require an explicit user request and an ALLOW=1 prefix.");
    }
  }
}
