#!/usr/bin/env bash
# Reduces one audit transcript to what the leg read, ran and wrote, for committing.
#
#   scripts/audit-redact.sh claude|codex|text <in> <out>
#   scripts/audit-redact.sh check <transcripts dir>
#
# claude: only the assistant and user records, each cut to its type, timestamp, parent tool call and
#         message, and the message without its id, its token usage or its thinking blocks (empty
#         text and an encrypted signature). The harness's init, hook and result records, session
#         and request ids, and the duplicated tool output go: they hold local paths, installed
#         plugins, cost and sign-in dates.
# codex:  the header's working directory and session id lines go.
# text:   the rollup prompt, which needs only the path rewrite below.
#
# Every kind then has home directories rewritten to `~` and the OS user's name to `user`, since a
# leg's own commands (`ls -l`, `id`, `which node`) print both. REDACT_USERS overrides the names, as
# space-separated words; it defaults to the user running this. Home paths keep their layout under
# `~` (`~/src/wc44`): what is hidden is the account, not where a checkout sits. REDACT_ROOT, when
# set, is the repository's own path, rewritten to `.`: a checkout outside a home directory is a path
# from one machine too, which no tracked file holds.
#
# check: the removal above is by known field and line, so it fails open when a harness adds a field
#        or a header line. This asserts the result instead, and exits 1 naming each hit; the runner
#        calls it before declaring a run complete. It is also what catches a `sed` without `\b`.
set -euo pipefail

kind=${1:?kind: claude, codex, text or check}
in=${2:?input file or directory}
users=${REDACT_USERS:-$(id -un)}

if [ "$kind" = check ]; then
  pattern='/home/|/Users/|session id:|"session_id"|"request_id"|workdir:|total_cost|credential_expires|"usage"|"msg_'
  for name in $users; do pattern+="|\\b${name}\\b"; done
  [ -z "${REDACT_ROOT:-}" ] || pattern+="|$(printf '%s' "$REDACT_ROOT" | sed 's/[][\\.*^$+?(){}|]/\\&/g')/"
  if grep -rnoE "$pattern" "$in"; then
    echo "audit-redact: the transcripts above still carry metadata; nothing is complete until they do not" >&2
    exit 1
  fi
  exit 0
fi

out=${3:?output file}

paths() {
  local expr='' name
  [ -z "${REDACT_ROOT:-}" ] || expr="s#$(printf '%s' "$REDACT_ROOT" | sed 's/[][\\.*^$+?(){}|#]/\\&/g')/#./#g; "
  expr+='s#/home/[A-Za-z0-9._-]+#~#g; s#/Users/[A-Za-z0-9._-]+#~#g'
  for name in $users; do
    expr+="; s#\\b${name}\\b#user#g"
  done
  sed -E "$expr"
}

case "$kind" in
  claude)
    jq -c 'select(.type == "assistant" or .type == "user")
           | {type, timestamp, parent_tool_use_id, message}
           | .message |= (del(.id, .usage)
                          | if (.content | type) == "array"
                            then .content |= map(select(.type != "thinking" and .type != "redacted_thinking"))
                            else . end)' "$in" | paths > "$out"
    ;;
  codex)
    sed -E '/^(workdir|session id): /d' "$in" | paths > "$out"
    ;;
  text)
    paths < "$in" > "$out"
    ;;
  *)
    echo "audit-redact: unknown kind '$kind'; expected claude, codex or text" >&2
    exit 1
    ;;
esac
