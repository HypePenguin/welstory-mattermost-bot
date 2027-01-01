import test from "node:test";
import assert from "node:assert/strict";
import { manualSender } from "../scripts/manual.ts";
import { formatLunchMessage } from "../src/menu.ts";

function setup(ok = true) {
  const calls = [];
  let time = new Date("2026-12-31T14:58:00Z");
  const sender = manualSender(async (_url, options) => {
    calls.push(JSON.parse(options.body));
    return new Response(ok ? "ok" : "error", { status: ok ? 200 : 503 });
  }, () => time);
  const prepare = (date = "20261231", menus = [{ name: "떡국", components: [] }], extra) =>
    sender.prepare(date, menus, extra, new URL("https://example.invalid/hooks/mock"));
  return { calls, prepare, send: (id, date = "20261231") => sender.send(id, date), advance(ms) { time = new Date(+time + ms); } };
}

test("미리보기에는 웹훅 주소가 없고 한 번 확인한 메시지만 게시한다", async () => {
  const { calls, prepare, send } = setup();
  const draft = prepare();
  assert.ok(draft.id);
  assert.ok(!JSON.stringify(draft).includes("hooks"));
  assert.ok((await send("invalid")).error);
  assert.equal(calls.length, 0);
  const [first, second] = await Promise.all([send(draft.id), send(draft.id)]);
  assert.ok(first.message);
  assert.ok(second.error);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].attachments, JSON.parse(JSON.stringify(draft.cards)));
  assert.match(calls[0].text, /2026년 12월 31일/);
  assert.match(calls[0].text, /오늘의 싸밥/);
  assert.equal(calls[0].channel, undefined);
  assert.ok(prepare().error);
});

test("빈 식단과 잘못된 날짜는 거부하고 공존식단만 등록된 날은 허용한다", () => {
  const { prepare, calls } = setup();
  for (const date of ["20270229", "20270132", "2027-01-01", "invalid", ""]) assert.ok(prepare(date).error);
  assert.ok(prepare(undefined, [], { 도시락: ["  "] }).error);
  assert.ok(prepare(undefined, [], { 도시락: ["덮밥"] }).id);
  assert.equal(calls.length, 0);
});

test("새 미리보기, 확인 시간 만료 및 한국 시간 자정 이후에는 이전 요청을 거절한다", async () => {
  const { prepare, send, calls, advance } = setup();
  const old = prepare();
  const current = prepare();
  assert.ok((await send(old.id)).error);
  advance(100_000);
  const late = prepare();
  advance(20_000);
  assert.ok((await send(late.id)).error);
  assert.ok((await send(current.id)).error);
  const expired = prepare("20270101");
  advance(120_001);
  assert.ok((await send(expired.id, expired.date)).error);
  assert.equal(calls.length, 0);
});

test("웹훅 오류 시 자동 재전송하지 않고 주소를 노출하지 않는다", async () => {
  const { prepare, send, calls } = setup(false);
  const draft = prepare();
  const result = await send(draft.id);
  assert.ok(result.error);
  assert.ok(!result.error.includes("hooks"));
  assert.ok((await send(draft.id)).error);
  assert.equal(calls.length, 1);
});

test("선택 날짜와 최종 확인이 일치할 때만 자동 게시와 같은 형식으로 한 번 전송한다", async () => {
  const { prepare, send, calls } = setup();
  const past = prepare("20261229");
  const menus = [{ name: "닭곰탕", components: [] }];
  const extra = {도시락:["떡볶이"]};
  const next = prepare("20270105", menus, extra);
  assert.ok(past.id && next.id);
  assert.ok((await send(past.id, past.date)).error);
  assert.ok((await send(next.id, past.date)).error);
  assert.equal(calls.length, 0);
  assert.match((await send(next.id, next.date)).message, /2027년 01월 05일/);
  assert.ok((await send(next.id, next.date)).error);
  assert.equal(calls.length, 1);
  const scheduled = formatLunchMessage(next.date, menus, extra);
  assert.equal(calls[0].text, scheduled.text);
  assert.deepEqual(calls[0].attachments, JSON.parse(JSON.stringify(scheduled.attachments)));
  assert.equal(calls[0].text.split("\n")[0], "### 🍽️ 오늘의 싸밥");
  assert.match(calls[0].text, /2027년 01월 05일 \(화\)/);
  assert.match(calls[0].attachments[0].text,/닭곰탕/);
  assert.match(calls[0].attachments.at(-1).text,/떡볶이/);
});

test("이전 날짜도 선택해서 보낼 수 있다", async () => {
  const { prepare, send, calls } = setup();
  const past = prepare("20261229");
  assert.ok((await send(past.id, past.date)).message);
  assert.match(calls[0].text, /2026년 12월 29일/);
  assert.equal(calls[0].text.split("\n")[0], "### 🍽️ 오늘의 싸밥");
  assert.equal(calls[0].attachments.at(-1).text, "*오늘 메뉴 정보 없음*");
});
