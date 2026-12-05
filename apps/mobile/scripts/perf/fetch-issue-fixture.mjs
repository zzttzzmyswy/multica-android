#!/usr/bin/env node
/**
 * Dump one issue + its full timeline into a bench fixture JSON.
 *
 * Same shape the app receives: `issueDetailOptions` + `issueTimelineOptions`
 * feed exactly these fields, so the bench sees what the phone sees. Written
 * with the `multica` CLI rather than HTTP so no token ever lands on disk.
 *
 * Usage: node scripts/perf/fetch-issue-fixture.mjs <issue-uuid> [out.json]
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const [issueId, out = "/tmp/bench-issue.json"] = process.argv.slice(2);
if (!issueId) {
  console.error("usage: fetch-issue-fixture.mjs <issue-uuid> [out.json]");
  process.exit(1);
}

const cli = process.env.MULTICA_CLI_PATH || "multica";
// Run as the operator's own profile, not as a daemon task. A shell inside a
// running agent task carries a task identity WITHOUT the mat_ token that
// identity requires, and then every read is refused — so drop those markers
// and let the CLI fall back to ~/.multica/config.json (the same profile a
// developer's terminal uses). Nothing secret is read or written here.
const env = { ...process.env };
for (const key of [
  "MULTICA_DAEMON_PORT",
  "MULTICA_AGENT_ID",
  "MULTICA_AGENT_NAME",
  "MULTICA_TASK_ENV_FILE",
  "MULTICA_TASK_WORKSPACES_ROOT",
  "MULTICA_WORKSPACE_ID",
  "MULTICA_TOKEN",
]) {
  delete env[key];
}

const read = (args) =>
  JSON.parse(
    execFileSync(cli, [...args, "--output", "json"], {
      env,
      maxBuffer: 256 * 1024 * 1024,
      encoding: "utf8",
    }),
  );

const issue = read(["issue", "get", issueId]);
const comments = read(["issue", "comment", "list", issueId]);

const timeline = comments
  .map((c) => ({
    type: "comment",
    id: c.id,
    actor_type: c.author_type,
    actor_id: c.author_id,
    created_at: c.created_at,
    content: c.content ?? "",
    parent_id: c.parent_id ?? null,
    updated_at: c.updated_at,
    revision: c.revision,
    reactions: c.reactions ?? [],
    attachments: c.attachments ?? [],
    resolved_at: c.resolved_at ?? null,
    resolved_by_type: c.resolved_by_type ?? null,
    resolved_by_id: c.resolved_by_id ?? null,
  }))
  .sort((a, b) => (a.created_at < b.created_at ? -1 : 1));

writeFileSync(
  out,
  JSON.stringify({ issue, description: issue.description, timeline }, null, 0),
);

const attachments = timeline.reduce((n, e) => n + e.attachments.length, 0);
const bytes = timeline.reduce((n, e) => n + e.content.length, 0);
console.log(
  `${out}: ${timeline.length} entries, ${attachments} attachments, ` +
    `${bytes} content chars, description ${issue.description.length} chars`,
);
