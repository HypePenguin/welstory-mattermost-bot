import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { lunch10, readSaved } from "../src/uploaded.ts";
import { formatLunchMessage, seoulDate } from "../src/menu.ts";
import { manualSender } from "../scripts/manual.ts";

const id = "REST000133";
const date = "20270105";
const sample = {도시락:["두부덮밥","배추김치"], 샌드위치:["에그샌드위치","우유"], 샐러드:["치킨샐러드","드레싱"]};
const menus = [{ name: "닭곰탕", courseType: "BB", components: [] }];

test("직접 등록한 10층 식단과 웰스토리 메뉴를 함께 수동 전송할 수 있다", () => {
  const food = lunch10(date, id, {days:{[date]:sample}});
  assert.deepEqual(food, sample);
  const message = formatLunchMessage(date, menus, food);
  const sender = manualSender(undefined, () => new Date("2027-01-05T00:00:00Z"));
  const draft = sender.prepare(date, menus, food, new URL("https://example.invalid/hooks/test"));
  assert.deepEqual(draft.cards, message.attachments);
  assert.match(draft.cards[1].text, /에그샌드위치 · 우유/);
});

test("미등록일과 메뉴가 비어 있는 날에는 20층 카드를 유지한다", () => {
  for(const days of [{},{[date]:{}},{"20270106":sample}]){
    const result = lunch10(date,id,{days});
    assert.equal(result, undefined);
    const [welstory, gongjon] = formatLunchMessage(date, menus, result).attachments;
    assert.match(welstory.text, /닭곰탕/);
    assert.equal(gongjon.text, "*오늘 메뉴 정보 없음*");
  }
});

test("기존 저장 데이터에 추가 설정이 있어도 날짜별 식단만 읽는다", () => {
  const days = {[date]:sample};
  assert.deepEqual(readSaved(JSON.stringify({days, legacy:true})), {days});
});

test("Actions 캐시 모드에서 10층 유무에 따른 전송, 두 층 모두 빈 날 건너뛰기", () => {
  const today = seoulDate();
  for (const has20 of [true, false]) for (const has10 of [true, false]) {
    const mock = `
      globalThis.fetch = async (url, opts) => {
        console.log("REQUEST");
        if (String(url) !== "https://example.invalid/hooks/test" || opts.method !== "POST") throw Error();
        console.log("SENT", opts.body);
        return new Response("ok");
      };
    `;
    const result = spawnSync(process.execPath, ["--import", "data:text/javascript," + encodeURIComponent(mock), "src/index.ts", "--send"], {
      cwd: new URL("../", import.meta.url), encoding: "utf8",
      env: { ...process.env, LUNCH_FLOOR10_CACHE: JSON.stringify({days:has10 ? {[today]:sample} : {}}),
        WELSTORY_RESTAURANT_ID: id, MATTERMOST_WEBHOOK_URL: "https://example.invalid/hooks/test",
        LUNCH_MENU_CACHE: JSON.stringify({ restaurantId: id, days: { [today]: has20 ? menus : [] } }) },
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.match(/^REQUEST/gm)?.length ?? 0, has20 || has10 ? 1 : 0);
    assert.equal(result.stdout.match(/^SENT /gm)?.length ?? 0, has20 || has10 ? 1 : 0);
    assert.equal(result.stdout.includes("닭곰탕"), has20);
    assert.equal(result.stdout.includes("두부덮밥"), has10);
    if (!has10 && has20) assert.match(result.stdout, /오늘 메뉴 정보 없음/);
    if (!has10 && !has20) assert.match(result.stdout, /건너뜁니다/);
  }
});
