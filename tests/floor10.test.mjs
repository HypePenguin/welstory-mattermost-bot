import assert from "node:assert/strict";
import { test } from "node:test";
import { floor10Calendar } from "../scripts/floor10.ts";
import { multicampus } from "../src/uploaded.ts";

const today = "20261231";
const menu = {도시락:["백미밥"]};
const saved = {days:{20261230:menu,20270108:menu,20270104:{},20270105:menu}};

test("20층 범위 밖의 직접 등록 식단도 집계하고 지난 날짜와 빈 날은 제외한다", () => {
  const result = floor10Calendar(today, [today, "20270105"], multicampus, saved);
  assert.deepEqual(result.confirmed, ["20270105", "20270108"]);
  assert.deepEqual(result.dates, [today, "20270104", "20270105", "20270108"]);
});

test("다른 식당에는 멀티캠퍼스의 10층 식단을 표시하지 않는다", () => {
  assert.deepEqual(floor10Calendar(today, [today], "other", saved), {dates:[today],confirmed:[]});
});

test("오늘 메뉴가 있으면 당일부터 집계하고 미등록 시 20층 일정만 유지한다", () => {
  assert.deepEqual(floor10Calendar(today, [], multicampus, {days:{[today]:menu}}).confirmed, [today]);
  assert.deepEqual(floor10Calendar(today, [today], multicampus, {days:{}}), {dates:[today],confirmed:[]});
});
