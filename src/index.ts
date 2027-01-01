import { localSaved, lunch10, sourceFor } from "./uploaded.ts";
import { parseWebhookUrl, postLunch } from "./mattermost.ts";
import { formatLunchMessage, preview, type LunchMenu } from "./menu.ts";
import { connectWelstory, fetchLunch, listRestaurants } from "./welstory.ts";

function required(name: string): string {
  const value = process.env[name];
  if (!value?.trim()) {
    throw new Error(`필수 설정이 비어 있습니다. ${name} 값을 설정하세요.`);
  }
  return value;
}

function login() {
  return connectWelstory(required("WELSTORY_ID").trim(), required("WELSTORY_PW"));
}

async function todayMenus(restaurantId: string, date: string): Promise<LunchMenu[]> {
  const snapshot = process.env.LUNCH_MENU_CACHE;
  if (!snapshot) return (await fetchLunch(await login(), restaurantId, date)).menus;

  const { restaurantId: savedId, days } = JSON.parse(snapshot);
  if (savedId !== restaurantId || !Array.isArray(days?.[date])) {
    throw new Error(`${date}에 해당하는 식단을 동기화해주세요. 식당과 날짜가 일치하는 자료가 없습니다.`);
  }
  console.log(`${date} 식당과 날짜를 확인해 동기화된 메뉴를 읽었습니다.`);
  return days[date];
}

async function main([mode = "--preview", ...rest]: string[]) {
  if (rest.length || !["--sample", "--list-restaurants", "--preview", "--send"].includes(mode)) {
    throw new Error("실행 옵션을 확인하세요. --sample, --list-restaurants, --preview, --send 중 하나를 사용하세요.");
  }

  // One-off delivery on Saturday, using Monday's saved cards.
  const date = "20270104";
  if (mode === "--send") {
    const target = Date.parse("2027-01-02T09:00:00+09:00");
    const delay = target - Date.now();
    if (delay > 12 * 60_000) throw Error("예약 대기 시간이 너무 깁니다.");
    while (Date.now() < target) {
      await new Promise(resolve => setTimeout(resolve, Math.max(1, target - Date.now())));
    }
    if (Date.now() >= target + 15 * 60_000) throw Error("일회성 발송 시각이 지났습니다.");
  }
  if (!process.env.LUNCH_MENU_CACHE) throw Error("식단 저장값이 없습니다.");
  if (mode === "--sample") {
    const sample = formatLunchMessage(date, [
      {
        courseType: "BB",
        name: "닭갈비",
        components: [{ name: "닭갈비" }, { name: "잡곡밥" }, { name: "콩나물국" }],
      },
      {
        courseType: "CC",
        name: "두부 비빔밥",
        components: [{ name: "두부 비빔밥" }, { name: "미소된장국" }],
      },
    ], {
      도시락: ["김치볶음밥", "계란후라이"],
      샌드위치: ["크랜베리닭가슴살샌드위치", "음료"],
      샐러드: ["치즈함박고구마샐러드", "렌치드레싱", "음료"],
    });
    console.log(preview(sample));
    return;
  }

  if (mode === "--list-restaurants") {
    const restaurants = await listRestaurants(await login());
    if (!restaurants.length) {
      console.log("웰스토리 앱의 즐겨찾기에 식당을 추가한 뒤 다시 실행하세요.");
    }
    for (const restaurant of restaurants) {
      console.log(`${restaurant.id}\t${restaurant.name}`);
    }
    return;
  }

  const webhook = mode === "--send" ? parseWebhookUrl(required("MATTERMOST_WEBHOOK_URL")) : undefined;
  const restaurantId = required("WELSTORY_RESTAURANT_ID").trim();
  const saved = localSaved();
  const menus = await todayMenus(restaurantId, date);
  const gongjon = lunch10(date, restaurantId, saved);
  if (!menus.length && !gongjon) throw Error("월요일 식단이 없습니다.");
  console.log(date, "10층", sourceFor(saved, date), gongjon ? "식단 확인" : "메뉴 정보 없음");

  const message = formatLunchMessage(date, menus, gongjon);
  if (!webhook) {
    console.log(preview(message));
    return;
  }
  await postLunch(webhook, message);
  console.log(`${date} 중식 카드 ${message.attachments.length}개를 Mattermost에 한 번 게시했습니다.`);
}

void main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "점심봇 실행에 실패했습니다.");
  process.exitCode = 1;
});
