import test from "node:test";
import assert from "node:assert/strict";
import { listRestaurants, WelstoryDenied } from "../src/welstory.ts";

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
