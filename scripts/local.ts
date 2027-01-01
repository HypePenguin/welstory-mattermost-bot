import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { threadId } from "node:worker_threads";

export const repository = "HypePenguin/welstory-mattermost-bot";
export const gh = process.env.LUNCH_GH || "gh";
const folder = new URL("../.local/", import.meta.url);
type Check = "sync" | "manual";

export function record(check: Check, ok: boolean, message: string, status?: number) {
  mkdirSync(folder, { recursive: true });
  const tmp = new URL(`${check}-${process.pid}-${threadId}.tmp`, folder);
  writeFileSync(tmp, JSON.stringify({ ok, message, status, at: new Date().toISOString() }));
  renameSync(tmp, new URL(`${check}.json`, folder));
}

export function lastCheck(check: Check) {
  const file = new URL(`${check}.json`, folder);
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
}
