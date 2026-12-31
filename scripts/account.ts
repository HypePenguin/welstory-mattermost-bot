import { Worker } from "node:worker_threads";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { LunchMenu } from "../src/menu.ts";
import { WelstoryDenied } from "../src/welstory.ts";
import { retryTime } from "./local.ts";

interface Profile {
  username: string;
  restaurant?: string;
  checkedAt: number;
}

type Reply = { profile: Profile; menus?: LunchMenu[]; syncError?: string };

function startWorker() {
  const worker = new Worker(new URL("./account-worker.ts", import.meta.url));
  worker.unref();
  return {
    close() { void worker.terminate(); },
    query(action?: string) {
      return new Promise<Reply>((resolve, reject) => {
        const timer = setTimeout(fail, action === "sync" ? 150_000 : 45_000);
        function cleanup() {
          clearTimeout(timer);
          worker.off("exit", fail).off("error", fail).off("message", receive);
        }
        function fail() {
          cleanup();
          reject(new Error("웰스토리 연결 실패"));
        }
        function receive(reply: Reply | {denied: true} | null) {
          if (!reply) return fail();
          cleanup();
          if ("denied" in reply) return reject(new WelstoryDenied());
          resolve(reply);
        }
        worker.once("error", fail).once("exit", fail).once("message", receive);
        worker.postMessage(action);
      });
    },
  };
}

export function dashboardAccount(folder: URL, discardDraft: () => void, start = startWorker, pause = retryTime) {
  const preference = new URL("dashboard-login.txt", folder);
  let worker: ReturnType<typeof startWorker> | undefined;
  let profile: Profile | null = null;
  let initial = true;
  let denied = false;

  function clear() {
    worker?.close();
    worker = undefined;
    profile = null;
    discardDraft();
  }

  function active() {
    if (existsSync(preference) && readFileSync(preference, "utf8") !== "on") clear();
    return profile;
  }

  function remember(value: "on" | "off") {
    mkdirSync(folder, { recursive: true });
    writeFileSync(preference, value);
  }

  async function query(action?: string) {
    try {
      if (!worker && pause() > Date.now()) throw new WelstoryDenied();
      worker ??= start();
      const result = await worker.query(action);
      profile = result.profile;
      denied = false;
      return result;
    } catch (error) {
      denied = error instanceof WelstoryDenied;
      clear();
      throw error;
    }
  }

  return {
    active,
    denial() {
      return denied ? {status: 403, retryAt: pause()} : undefined;
    },
    async update(action: string) {
      const auto = initial && (!existsSync(preference) || readFileSync(preference, "utf8") === "on");
      initial = false;
      if (action === "/logout") {
        denied = false;
        clear();
        remember("off");
        return null;
      }
      if (action === "/login") {
        if (active()) return profile;
        await query();
        remember("on");
      } else if (auto || (active() && (action === "/refresh" || Date.now() - profile!.checkedAt >= 300_000))) {
        await query();
      }
      return active();
    },
    async lunch(date: string) {
      if (!active()) throw new Error("로그인이 필요합니다.");
      return query(date);
    },
    async sync() {
      if (!active()) throw new Error("로그인이 필요합니다.");
      return (await query("sync")).syncError;
    },
  };
}
