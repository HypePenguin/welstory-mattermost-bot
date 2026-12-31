import type { GongjonMenu } from "./menu.ts";
import { fetchGongjon, multicampus } from "./gongjon.ts";
import { existsSync, readFileSync } from "node:fs";

export const columns = ["도시락", "샌드위치", "샐러드"] as const;
export const variable = "LUNCH_FLOOR10_CACHE";
export const localFile = new URL("../.local/floor10.json", import.meta.url);
export type Saved = { days: Record<string, GongjonMenu>; fallback: boolean };

export function validateMenu(value: unknown): GongjonMenu {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("식단 형식 오류");
  const result: GongjonMenu = {};
  for (const [key, list] of Object.entries(value)) {
    const category = columns.find(c => c === key);
    if (!category || !Array.isArray(list) || list.length > 15 ||
        !list.every(s => typeof s === "string" && s.trim() && s.length <= 100 && !/[\r\n]/.test(s))) {
      throw Error("메뉴 입력을 확인하세요.");
    }
    if (list.length) result[category] = list.map(s => s.trim());
  }
  return result;
}

export function readSaved(raw?: string): Saved {
  if (!raw) return { days: {}, fallback: false };
  const value = JSON.parse(raw);
  if (typeof value?.fallback !== "boolean" || typeof value.days !== "object" || !value.days || Array.isArray(value.days)) {
    throw Error("10층 저장 정보 오류");
  }
  const result: Saved = { days: {}, fallback: value.fallback };
  for (const [date, menu] of Object.entries(value.days)) {
    if (!/^\d{8}$/.test(date)) throw Error("10층 날짜 오류");
    result.days[date] = validateMenu(menu);
  }
  return result;
}

export function localSaved(): Saved {
  const raw = process.env[variable] ?? (existsSync(localFile) ? readFileSync(localFile, "utf8") : "");
  return readSaved(raw);
}

export function sourceFor(saved: Saved, date: string) {
  return Object.hasOwn(saved.days, date) ? "upload" : saved.fallback ? "web" : "empty";
}

export async function lunch10(date: string, restaurant: string, saved: Saved, request = fetch) {
  if (restaurant !== multicampus) return;
  const source = sourceFor(saved, date);
  if (source === "web") return fetchGongjon(date, restaurant, request);
  const menu = saved.days[date];
  return menu && Object.keys(menu).length ? menu : undefined;
}
