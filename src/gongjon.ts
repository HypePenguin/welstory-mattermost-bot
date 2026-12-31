import type { GongjonMenu } from "./menu.ts";

// The Seoul campus feed is specific to Multicampus. Never mix it with another site.
export const multicampus = "REST000133";
const base = "https://datagyu.github.io/SSAFY-Seoul-menu/data/";

function dish(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 120;
}

function parse(data: unknown, day: string): GongjonMenu | undefined {
  if (!data || typeof data !== "object" || !("date" in data) || data.date !== day ||
      !("floors" in data) || !data.floors || typeof data.floors !== "object") {
    throw new Error("식단 날짜 또는 형식 불일치");
  }
  if (!("10" in data.floors) || data.floors["10"] == null) return;
  if (!Array.isArray(data.floors["10"])) throw new Error("10층 식단 형식 불일치");

  const menu: GongjonMenu = {};
  for (const row of data.floors["10"]) {
    if (!Array.isArray(row)) continue;
    const [main, label, sides = []] = row;
    const category: unknown = label === "브런치" ? "샌드위치" : label;
    if (category !== "도시락" && category !== "샌드위치" && category !== "샐러드") continue;
    if (!dish(main) || !Array.isArray(sides) || sides.length > 20 || !sides.every(dish)) continue;
    menu[category] = [main.trim(), ...sides.map(item => item.trim())];
  }
  if (Object.keys(menu).length) return menu;
  if (data.floors["10"].length) throw new Error("10층 식단 항목 확인 필요");
}

export interface GongjonResult {
  menu?: GongjonMenu;
  failed?: boolean;
}

export async function inspectGongjon(
  date: string, restaurantId: string, request: typeof fetch = fetch,
): Promise<GongjonResult> {
  if (restaurantId !== multicampus || !/^\d{8}$/.test(date)) return {};
  const day = date.slice(0, 4) + "-" + date.slice(4, 6) + "-" + date.slice(6);
  try {
    const response = await request(base + day + ".json", {
      redirect: "error", signal: AbortSignal.timeout(5000), cache: "no-store",
    });
    if (response.status === 404) return {};
    if (!response.ok) return { failed: true };
    return { menu: parse(await response.json(), day) };
  } catch {
    return { failed: true };
  }
}

// Missing data and network errors both fall back to the normal empty MM card.
export async function fetchGongjon(date: string, restaurantId: string, request: typeof fetch = fetch) {
  return (await inspectGongjon(date, restaurantId, request)).menu;
}
