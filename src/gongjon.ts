import type { GongjonMenu } from "./menu.ts";

// The Seoul campus feed is specific to Multicampus. Never mix it with another site.
const multicampus = "REST000133";
const base = "https://datagyu.github.io/SSAFY-Seoul-menu/data/";

function dish(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 120;
}

function parse(data: unknown, day: string): GongjonMenu | undefined {
  if (!data || typeof data !== "object" || !("date" in data) || data.date !== day ||
      !("floors" in data) || !data.floors || typeof data.floors !== "object" ||
      !("10" in data.floors) || !Array.isArray(data.floors["10"])) return;

  const menu: GongjonMenu = {};
  for (const row of data.floors["10"]) {
    if (!Array.isArray(row)) continue;
    const [main, label, sides = []] = row;
    const category: unknown = label === "브런치" ? "샌드위치" : label;
    if (category !== "도시락" && category !== "샌드위치" && category !== "샐러드") continue;
    if (!dish(main) || !Array.isArray(sides) || sides.length > 20 || !sides.every(dish)) continue;
    menu[category] = [main.trim(), ...sides.map(item => item.trim())];
  }
  return Object.keys(menu).length ? menu : undefined;
}

export async function fetchGongjon(
  date: string, restaurantId: string, request: typeof fetch = fetch,
): Promise<GongjonMenu | undefined> {
  if (restaurantId !== multicampus || !/^\d{8}$/.test(date)) return;
  const day = date.slice(0, 4) + "-" + date.slice(4, 6) + "-" + date.slice(6);
  try {
    const response = await request(base + day + ".json", {
      redirect: "error", signal: AbortSignal.timeout(5000), cache: "no-store",
    });
    if (!response.ok) return;
    return parse(await response.json(), day);
  } catch {
    // A missing or unavailable weekly menu must not block the Welstory post.
    return;
  }
}
