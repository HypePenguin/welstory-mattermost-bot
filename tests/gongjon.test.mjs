import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fetchGongjon } from "../src/gongjon.ts";
import { formatLunchMessage, seoulDate } from "../src/menu.ts";
import { manualSender } from "../scripts/manual.ts";

const id = "REST000133";
const date = "20270105";
const sample = {
  date: "2027-01-05",
  floors: {
    "10": [["두부덮밥", "도시락", ["배추김치"]], ["에그샌드위치", "브런치", ["우유"]], ["치킨샐러드", "샐러드", ["드레싱"]]],
    "20": [["무시할 자료", "A 한식", []]],
  },
};
const menus = [{ name: "닭곰탕", courseType: "BB", components: [] }];

test("싸밥서울 10층만 읽고 20층 웰스토리와 같은 방식으로 수동 전송을 준비한다", async () => {
  const food = await fetchGongjon(date, id, async (url, options) => {
    assert.equal(url, "https://datagyu.github.io/SSAFY-Seoul-menu/data/2027-01-05.json");
    assert.equal(options.redirect, "error");
    assert.ok(options.signal);
    assert.equal(options.headers, undefined);
    return Response.json(sample);
  });
  assert.deepEqual(food, { 도시락: ["두부덮밥","배추김치"], 샌드위치: ["에그샌드위치","우유"], 샐러드: ["치킨샐러드","드레싱"] });
  const message = formatLunchMessage(date, menus, food);
  assert.doesNotMatch(JSON.stringify(message), /무시할 자료/);
  const sender = manualSender(undefined, () => new Date("2027-01-05T00:00:00Z"));
  const draft = sender.prepare(date, menus, food, new URL("https://example.invalid/hooks/test"));
  assert.deepEqual(draft.cards, message.attachments);
  assert.match(draft.cards[1].text, /에그샌드위치 · 우유/);
});

test("누락, 날짜 불일치, 잘못된 응답과 네트워크 장애에도 20층 카드를 유지한다", async () => {
  for (const request of [
    async () => new Response("", { status: 404 }),
    async () => new Response("", { status: 503 }),
    async () => new Response("not json"),
    async () => Response.json({ ...sample, date: "2027-01-06" }),
    async () => Response.json({ date: sample.date, floors: { "20": sample.floors["20"] } }),
    async () => Response.json({ date: sample.date, floors: { "10": [null, [1, "도시락", []], ["a","샐러드",[{}]]] } }),
    async () => { throw new DOMException("timeout", "TimeoutError"); },
  ]) {
    const result = await fetchGongjon(date, id, request);
    assert.equal(result, undefined);
    const [welstory, gongjon] = formatLunchMessage(date, menus, result).attachments;
    assert.match(welstory.text, /닭곰탕/);
    assert.equal(gongjon.text, "*오늘 메뉴 정보 없음*");
  }
});

test("다른 식당, 잘못된 날짜에는 외부 요청을 보내지 않는다", async () => {
  let count = 0;
  const request = async () => { count++; return Response.json(sample); };
  await fetchGongjon(date, "OTHER", request);
  await fetchGongjon("../index", id, request);
  assert.equal(count, 0);
});

test("Actions 캐시 모드에서 10층 유무에 따른 전송, 두 층 모두 빈 날 건너뛰기", () => {
  const today = seoulDate();
  const data = { ...sample, date: today.replace(/^(....)(..)(..)$/, "$1-$2-$3") };
  for (const has20 of [true, false]) for (const has10 of [true, false]) {
    const mock = `
      globalThis.fetch = async (url, opts) => {
        if (String(url).startsWith("https://datagyu.github.io/")) return ${has10 ? "Response.json(" + JSON.stringify(data) + ")" : "new Response(null,{status:404})"};
        if (String(url) !== "https://example.invalid/hooks/test" || opts.method !== "POST") throw Error();
        console.log("SENT", opts.body);
        return new Response("ok");
      };
    `;
    const result = spawnSync(process.execPath, ["--import", "data:text/javascript," + encodeURIComponent(mock), "src/index.ts", "--send"], {
      cwd: new URL("../", import.meta.url), encoding: "utf8",
      env: { ...process.env, LUNCH_FLOOR10_CACHE: JSON.stringify({days:{},fallback:true}),
        WELSTORY_RESTAURANT_ID: id, MATTERMOST_WEBHOOK_URL: "https://example.invalid/hooks/test",
        LUNCH_MENU_CACHE: JSON.stringify({ restaurantId: id, days: { [today]: has20 ? menus : [] } }) },
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.match(/^SENT /gm)?.length ?? 0, has20 || has10 ? 1 : 0);
    assert.equal(result.stdout.includes("닭곰탕"), has20);
    assert.equal(result.stdout.includes("두부덮밥"), has10);
    if (!has10 && has20) assert.match(result.stdout, /오늘 메뉴 정보 없음/);
    if (!has10 && !has20) assert.match(result.stdout, /건너뜁니다/);
  }
});
