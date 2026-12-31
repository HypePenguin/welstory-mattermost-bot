import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { seoulDate, type LunchMenu } from "../src/menu.ts";
import { connectWelstory, prepareLunchLookup } from "../src/welstory.ts";

const repository = "HypePenguin/welstory-mattermost-bot";
const gh = process.argv[2] || "gh";

async function sync() {
  const settings = parseEnv(readFileSync(new URL("../.env", import.meta.url), "utf8"));
  const restaurantId = settings.WELSTORY_RESTAURANT_ID?.trim();
  if (!restaurantId || !settings.WELSTORY_ID?.trim() || !settings.WELSTORY_PW) {
    throw new Error(".env의 웰스토리 계정 및 식당 설정을 확인하세요.");
  }
  const info = JSON.parse(execFileSync(gh, ["api", `repos/${repository}`], { encoding: "utf8" }));
  if (!info.private || info.id !== 1519280508) {
    throw new Error("비공개 저장소 정보가 일치하지 않습니다.");
  }

  const client = await connectWelstory(settings.WELSTORY_ID.trim(), settings.WELSTORY_PW);
  const lookup = await prepareLunchLookup(client, restaurantId);
  const days: Record<string, LunchMenu[]> = {};
  const start = Date.now();
  for (let offset = 0; offset < 9; offset++) {
    const now = new Date(start + offset * 86_400_000);
    const weekday = new Date(now.getTime() + 9 * 3_600_000).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    const date = seoulDate(now);
    const { menus } = await lookup(date);
    days[date] = menus.map(({ name, courseType, components, imageUrl }) => ({
      name, courseType, imageUrl, components: components.map(dish => ({ name: dish.name })),
    }));
    console.log(date, menus.length);
  }

  // Publish the full range in one update so a failed lookup leaves the prior snapshot intact.
  execFileSync(gh, ["variable", "set", "LUNCH_MENU_CACHE", "--repo", repository], {
    input: JSON.stringify({ restaurantId, days }),
  });
  console.log("평일 식단 동기화 완료");
}

sync().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
