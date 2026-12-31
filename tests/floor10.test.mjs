import assert from "node:assert/strict";
import { test } from "node:test";
import { floor10Calendar } from "../scripts/floor10.ts";
import { multicampus } from "../src/gongjon.ts";

const today = "20261231";
const file = date => ({ type: "blob", path: "data/" + date + ".json" });
const lunch = (date, present = true) => Response.json({
  date, floors: present ? { "10": [["도시락 메뉴", "도시락", []]] } : { "20": [] },
});

test("20층 동기화 범위 밖인 10층 메뉴도 세고 이전 날짜와 20층 전용 파일은 제외한다", async () => {
  const load = floor10Calendar(async url => {
    if (url.startsWith("https://api.github.com/")) return Response.json({
      tree: ["2027-01-08", "2027-01-11", "2026-12-30", "2027-01-05"].map(file),
    });
    const date = url.slice(-15, -5);
    return lunch(date, ["2027-01-05", "2027-01-08"].includes(date));
  });
  const { status } = await load(today, ["20261230", today, "20270104"], multicampus);
  assert.deepEqual(status.confirmed, ["20270105", "20270108"]);
  assert.equal(status.incomplete, false);
});

test("미등록과 연결 실패를 구분하고 새로고침하면 최신 범위를 확인한다", async () => {
  let response = 404;
  const load = floor10Calendar(async url => {
    if (url.includes("/git/trees/")) return Response.json({ tree: [file("2026-12-31")] });
    return response === 200 ? lunch("2026-12-31") : new Response(null, { status: response });
  });
  const check = async force => (await load(today, [], multicampus, force)).status;
  assert.deepEqual(await check(), { confirmed: [], incomplete: false, todayFailed: false });
  response = 503;
  assert.equal((await check()).incomplete, false);
  assert.deepEqual(await check(true), { confirmed: [], incomplete: true, todayFailed: true });
  response = 200;
  assert.deepEqual((await check(true)).confirmed, [today]);
});

test("파일 목록 조회가 실패하면 확인할 수 있는 식단을 유지하고 일부 확인으로 표시한다", async () => {
  const load = floor10Calendar(async url => {
    if (url.includes("/git/trees/")) throw new Error("offline");
    return lunch("2026-12-31");
  });
  const { status } = await load(today, [today], multicampus);
  assert.deepEqual(status.confirmed, [today]);
  assert.equal(status.incomplete, true);
});
