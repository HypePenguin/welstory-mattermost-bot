import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { dashboardAccount } from "../scripts/account.ts";

function setup(t) {
  const path = mkdtempSync(join(tmpdir(), "lunch-profile-"));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  const state = { checks: 0, disposed: 0, draftsCleared: 0, fail: false };
  const open = () => dashboardAccount(pathToFileURL(path + sep), () => state.draftsCleared++, () => ({
    close() { state.disposed++; },
    async query() {
      state.checks++;
      if (state.fail) throw new Error("offline");
      return { profile: { username: "test-user", restaurant: "test", checkedAt: Date.now() } };
    },
  }));
  return { state, open };
}

test("앱 시작 시 인증하고 1분 갱신에서는 캐시를 쓰며 새로고침하면 재검증한다", async t => {
  const { state, open } = setup(t);
  const account = open();
  assert.equal(account.active(), null);
  assert.equal((await account.update("/account")).username, "test-user");
  await account.update("/account");
  assert.equal(state.checks, 1);
  await account.update("/refresh");
  assert.equal(state.checks, 2);
});

test("로그아웃 시 세션과 전송 대기를 지우고 재실행 후에도 직접 로그인할 때까지 유지한다", async t => {
  const { state, open } = setup(t);
  const account = open();
  await account.update("/account");
  assert.equal(await account.update("/logout"), null);
  assert.equal(state.disposed, 1);
  assert.equal(state.draftsCleared, 1);
  await assert.rejects(account.lunch("20261231"));
  const next = open();
  assert.equal(await next.update("/account"), null);
  assert.equal(await next.update("/refresh"), null);
  assert.equal(state.checks, 1);
  assert.equal((await next.update("/login")).username, "test-user");
  assert.equal((await open().update("/account")).username, "test-user");
});

test("인증이 실패하면 과거 로그인 정보를 표시하지 않으며 다시 로그인할 수 있다", async t => {
  const { state, open } = setup(t);
  const account = open();
  await account.update("/account");
  state.fail = true;
  await assert.rejects(account.update("/refresh"));
  assert.equal(account.active(), null);
  assert.equal(await account.update("/account"), null);
  state.fail = false;
  assert.equal((await account.update("/login")).username, "test-user");
});
