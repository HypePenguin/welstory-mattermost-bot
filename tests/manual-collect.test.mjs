import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { setImmediate } from "node:timers/promises";

test("수동 수집은 에뮬레이터 한 번만 실행하고 전송 없이 결과를 표시한다", async () => {
  const html = readFileSync(new URL("../dashboard/index.html", import.meta.url), "utf8");
  assert.match(html, /<h2>PC 자동 수집<\/h2>\s*<button[^>]*id="manualCollect"/);
  class Element {
    dataset = {theme: "dark"};
    style = {};
    setAttribute() {}
    replaceChildren() {}
    append() {}
  }
  const elements = Object.fromEntries([...html.matchAll(/\bid="([^"]+)"/g)].map(m => [m[1], new Element()]));
  const document = {
    documentElement: new Element(), getElementById: id => elements[id], createElement: () => new Element(),
    querySelectorAll: () => [elements.manualCollect, elements.emulator, elements.send],
  };
  const pending = Promise.withResolvers();
  const paths = [];
  const context = createContext({
    document, location: {hash: "#test"}, Option: Element, setInterval() {},
    async fetch(path) {
      paths.push(path);
      if (path === "/emulator") return pending.promise;
      return Response.json({ today: "20270101", emulator: {}, calendar: [], runs: [], confirmed: [] });
    },
  });
  for (const [, script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) runInContext(script, context);
  await setImmediate();
  const operation = elements.manualCollect.onclick();
  assert.equal(elements.manualCollect.disabled, true);
  assert.equal(elements.emulator.disabled, true);
  assert.equal(elements.send.disabled, true);
  assert.equal(elements.collectLabel.textContent, "수집 중…");
  await elements.manualCollect.onclick();
  await elements.emulator.onclick();
  pending.resolve(Response.json({message: "10장 저장 완료"}));
  await operation;
  assert.deepEqual(paths, ["/status", "/emulator", "/status"]);
  assert.equal(elements.collectionNote.textContent, "10장 저장 완료");
  assert.equal(elements.collectLabel.textContent, "수동 수집");
  assert.equal(elements.manualCollect.disabled, false);
});
