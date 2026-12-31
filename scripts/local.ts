import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { connectWelstory, listRestaurants, WelstoryDenied } from "../src/welstory.ts";
import { threadId } from "node:worker_threads";

export const repository = "HypePenguin/welstory-mattermost-bot";
export const gh = process.env.LUNCH_GH || "gh";
const folder = new URL("../.local/", import.meta.url);
type Check = "login" | "sync" | "manual";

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

// This is a local pause, not an estimate of when the service will grant access.
export function retryTime(check = lastCheck("login")) {
  if (check?.ok !== false || check.status !== 403) return 0;
  return Date.parse(check.at) + 5 * 60_000 || 0;
}

export function rememberDenial(error: WelstoryDenied) {
  if (retryTime() <= Date.now()) record("login", false, error.message, 403);
}

export async function checkLogin() {
  if (retryTime() > Date.now()) throw new WelstoryDenied();
  try {
    const settings = parseEnv(readFileSync(new URL("../.env", import.meta.url), "utf8"));
    const restaurantId = settings.WELSTORY_RESTAURANT_ID?.trim();
    if (!restaurantId || !settings.WELSTORY_ID?.trim() || !settings.WELSTORY_PW) {
      throw new Error("설정 누락");
    }
    const username = settings.WELSTORY_ID.trim();
    const client = await connectWelstory(username, settings.WELSTORY_PW);
    const restaurants = await listRestaurants(client);
    const restaurant = restaurants.find(item => item.id === restaurantId);
    if (!restaurant) {
      record("login", true, "인증 성공 · 식당 확인 필요");
      return { username, client, restaurant: undefined };
    }
    record("login", true, restaurant.name);
    return { username, client, restaurant };
  } catch (error) {
    if (error instanceof WelstoryDenied) {
      rememberDenial(error);
      throw error;
    }
    record("login", false, "계정 설정과 네트워크를 확인하세요.");
    throw new Error("웰스토리 로그인 또는 식당 조회 실패");
  }
}
