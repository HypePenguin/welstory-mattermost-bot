import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { dashboardAccount } from "../scripts/account.ts";
import { listRestaurants, WelstoryDenied } from "../src/welstory.ts";
import { retryTime } from "../scripts/local.ts";

function setup(t) {
  const path = mkdtempSync(join(tmpdir(), "lunch-profile-"));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  const state = { checks: 0, disposed: 0, draftsCleared: 0, fail: false, pause: 0, denied: false };
  const open = () => dashboardAccount(pathToFileURL(path + sep), () => state.draftsCleared++, () => ({
    close() { state.disposed++; },
    async query(action) {
      state.action = action;
      state.checks++;
      if (state.denied) {
        state.pause = Date.now() + 300_000;
        throw new WelstoryDenied();
      }
      if (state.fail) throw new Error("offline");
      return { profile: { username: "test-user", restaurant: "test", checkedAt: Date.now() } };
    },
  }), () => state.pause);
  return { state, open };
}

test("403 후 새 창과 로그인 연타도 추가 요청을 막고 대기 후 정상 복구한다", async t => {
  const {state,open}=setup(t);
  state.denied=true;
  const app=open();
  await assert.rejects(app.update("/account"),WelstoryDenied);
  assert.deepEqual(app.denial(),{status:403,retryAt:state.pause});
  await assert.rejects(app.update("/login"),WelstoryDenied);
  await assert.rejects(open().update("/account"),WelstoryDenied);
  assert.equal(state.checks,1);
  state.denied=false;
  state.pause=0;
  assert.equal((await app.update("/login")).restaurant,"test");
  assert.equal(app.denial(),undefined);
  assert.equal(state.checks,2);
});

test("활성 세션에서 동기화하고 로그아웃 후에는 수동 동기화를 거부한다", async t => {
  const {state,open}=setup(t);
  const app=open();
  await app.update("/account");
  await app.update("/login");
  assert.equal(state.checks,1);
  await app.sync();
  assert.equal(state.action,"sync");
  assert.equal(state.disposed,0);
  await app.update("/logout");
  await assert.rejects(app.sync());
  assert.equal(app.denial(),undefined);
});

test("403 대기 시간은 최초 실패 시각부터 계산한다",()=>{
  const at="2026-12-31T13:20:00Z";
  assert.equal(retryTime({at,ok:false,status:403}),Date.parse(at)+300000);
  assert.equal(retryTime({at,ok:true}),0);
  assert.equal(retryTime({at,ok:false}),0);
  assert.equal(retryTime(null),0);
});

test("웰스토리 403과 일반 오류를 구분하고 응답 원문을 반환하지 않는다", async () => {
  for (const statusCode of [403, 401, 503]) {
    const client = {async getRestaurants() {
      throw Object.assign(new Error("private upstream response"), {statusCode});
    }};
    await assert.rejects(listRestaurants(client), error => {
      assert.equal(error instanceof WelstoryDenied, statusCode === 403);
      assert.doesNotMatch(error.message, /private upstream/);
      return true;
    });
  }
});

test("동기화가 403으로 중단되면 세션과 게시 대기 내용을 해제한다", async t => {
  const {state,open}=setup(t);
  const app=open();
  await app.update("/account");
  state.denied=true;
  await assert.rejects(app.sync(),WelstoryDenied);
  assert.equal(app.active(),null);
  assert.equal(app.denial().status,403);
  assert.equal(state.disposed,1);
  assert.equal(state.draftsCleared,1);
});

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
