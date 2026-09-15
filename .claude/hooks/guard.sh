#!/usr/bin/env bash
# PreToolUse guard for CV-BUILDER.
# Blocks: .env access, git write ops, builds, deploys, test runs, test files.
# Escape hatch: prefix a bash command with `ALLOW=1 ` — only when the user
# explicitly asked for that command in the current turn.
set -u

payload=$(cat)
tool=$(printf '%s' "$payload" | jq -r '.tool_name // ""')

deny() {
  jq -cn --arg r "$1" '{hookSpecificOutput:{hookEventName:"PreToolUse",permissionDecision:"deny",permissionDecisionReason:$r}}'
  exit 0
}

# .env.example is public scaffolding; strip it before looking for real env files.
# Paths: any mention counts. Commands: only a real path argument counts, so prose
# that merely names the file (docs, a heredoc) is not mistaken for reading it.
hits_env_path() { printf '%s' "${1//.env.example/}" | grep -Eq '\.env'; }
hits_env_cmd() {
  printf '%s' "${1//.env.example/}" |
    grep -Eq '(^|[[:space:]"'"'"'=/])\.env(\.[A-Za-z0-9_-]+)*([[:space:]"'"'"';|&)]|$)'
}

if [ "$tool" = "Bash" ]; then
  cmd=$(printf '%s' "$payload" | jq -r '.tool_input.command // ""')
  case "$cmd" in ALLOW=1[[:space:]]*) exit 0 ;; esac

  hits_env_cmd "$cmd" && deny "Blocked: that command touches a real env file, which holds live credentials. Read .env.example instead."
  printf '%s' "$cmd" | grep -Eq '(^|[^a-z])printenv([^a-z]|$)' &&
    deny "Blocked: dumps the environment, which contains secrets."

  if printf '%s' "$cmd" | grep -Eq '(^|[^a-z-])git([^a-z-]|$)' &&
     printf '%s' "$cmd" | grep -Eq '(^|[^a-z-])(commit|push|merge|rebase|revert|reset|tag|cherry-pick|stash)([^a-z-]|$)'; then
    deny "Blocked: git write operations are manual-only. Ask the user; if they approved it this turn, re-run as: ALLOW=1 <command>"
  fi

  printf '%s' "$cmd" | grep -Eq '((npm|pnpm|yarn|bun)([[:space:]]+run)?[[:space:]]+(build|preview))|vite[[:space:]]+build|vercel[[:space:]]+(build|deploy|--prod)' &&
    deny "Blocked: builds are manual-only. Use 'npm run lint' to check code. If the user approved a build this turn: ALLOW=1 <command>"

  printf '%s' "$cmd" | grep -Eq '((npm|pnpm|yarn|bun)([[:space:]]+run)?[[:space:]]+test)|(^|[^a-z-])(vitest|jest|playwright|cypress|mocha)([^a-z-]|$)' &&
    deny "Blocked: test runs are manual-only. If the user approved it this turn: ALLOW=1 <command>"

  exit 0
fi

paths=$(printf '%s' "$payload" | jq -r '[.tool_input.file_path?, .tool_input.path?, .tool_input.notebook_path?, .tool_input.pattern?] | map(select(. != null)) | join(" ")')
hits_env_path "$paths" && deny "Blocked: real env files hold live credentials. Read .env.example instead."

case "$tool" in
  Write|Edit|NotebookEdit)
    printf '%s' "$paths" | grep -Eq '\.(test|spec)\.[jt]sx?$|(^|/)(__tests__|__mocks__|tests?|e2e|cypress)/' &&
      deny "Blocked: this project has no test suite by design. Only write tests when the user asks."
    ;;
esac
exit 0
