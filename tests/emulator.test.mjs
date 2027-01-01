import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Script } from "node:vm";
import { mergeMenus, readSnapshot } from "../scripts/sync.ts";
import { multicampus } from "../src/uploaded.ts";

const now = new Date("2026-12-31T15:01:00Z");
const meal = { name: "닭곰탕", courseType: "BB", components: [{ name: "닭곰탕" }, { name: "수수밥" }] };
const saved = { restaurantId: multicampus, days: {
  "20270104": [{ ...meal, imageUrl: "https://img.welstory.com/a.jpg" }],
  "20270111": [meal],
} };
const incoming = { "20270101": [], "20270104": [meal], "20270105": [meal],
  "20270106": [], "20270107": [], "20270108": [] };

test("한국 날짜와 앱의 평일 범위가 일치해야 저장한다", () => {
  const { snapshot, count } = mergeMenus(saved, incoming, now);
  assert.equal(count, 2);
  assert.deepEqual(snapshot.days["20270101"], []);
  assert.deepEqual(snapshot.days["20270111"], [meal]);
  assert.deepEqual(snapshot.days["20270104"], saved.days["20270104"]);
  assert.throws(() => mergeMenus(saved, { ...incoming, "20270102": [meal] }, now));
  assert.throws(() => mergeMenus(saved, { ...incoming, "20270106": undefined }, now));
});

test("앱의 메뉴가 바뀌면 이전 메뉴의 사진은 재사용하지 않는다", () => {
  const updated = { ...meal, name: "떡국", components: [{ name: "떡국" }, { name: "배추김치" }] };
  const { snapshot } = mergeMenus(saved, { ...incoming, "20270104": [updated] }, now);
  assert.deepEqual(snapshot.days["20270104"], [updated]);
  assert.equal(saved.days["20270104"][0].name, "닭곰탕");
});

test("중복 코너, 누락, 다른 식당, 잘린 반찬은 기존 식단을 덮어쓸 수 없다", () => {
  for (const rows of [[], [meal, meal], [{ ...meal, courseType: "CC" }], [{ ...meal, components: [] }]]) {
    assert.throws(() => mergeMenus(saved, { ...incoming, "20270104": rows }, now));
  }
  assert.throws(() => readSnapshot('{"restaurantId":"other","days":{}}'));
  assert.throws(() => readSnapshot('{"restaurantId":"REST000133","days":{"20270101":null}}'));
  assert.deepEqual(readSnapshot(JSON.stringify(saved)), saved);
});

test("관제에서 기기 실행과 MM 전송은 분리하고 웹 로그인과 수동 동기화를 제거한다", () => {
  const html = readFileSync(new URL("../dashboard/index.html", import.meta.url), "utf8");
  assert.match(html, /id="emulator"/);
  assert.match(html, /id="send"/);
  assert.doesNotMatch(html, /id="sync"|accountAction|loadProfile/);
  new Script(html.match(/<script>([\s\S]*?)<\/script>/)[1]);
});
