import { execFileSync } from "node:child_process";
import { seoulDate, type LunchMenu } from "../src/menu.ts";
import { prepareLunchLookup } from "../src/welstory.ts";
import { checkLogin, gh, record, repository } from "./local.ts";

async function sync() {
  const cli = process.argv[2] || gh;
  const info = JSON.parse(execFileSync(cli, ["api", `repos/${repository}`], { encoding: "utf8", timeout: 20000 }));
  if (!info.private || info.id !== 1519280508) {
    throw new Error("비공개 저장소 정보가 일치하지 않습니다.");
  }

  const {client, restaurant} = await checkLogin();
  if (!restaurant) throw new Error("웰스토리 즐겨찾기에서 식당을 확인하세요.");
  const restaurantId = restaurant.id;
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
  execFileSync(cli, ["variable", "set", "LUNCH_MENU_CACHE", "--repo", repository], {
    input: JSON.stringify({ restaurantId, days }),
    timeout: 20000,
  });
  record("sync", true, "평일 식단 동기화 완료");
  console.log("평일 식단 동기화 완료");
}

sync().catch(error => {
  record("sync", false, "GitHub 연결과 웰스토리 인증을 확인하세요.");
  console.error(error.message);
  process.exitCode = 1;
});
