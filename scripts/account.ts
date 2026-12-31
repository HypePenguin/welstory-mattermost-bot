import { Worker } from "node:worker_threads";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { LunchMenu } from "../src/menu.ts";

interface Profile {
  username: string;
  restaurant?: string;
  checkedAt: number;
}

type Reply = { profile: Profile; menus?: LunchMenu[] };

function startWorker() {
  const worker = new Worker(new URL("./account-worker.ts", import.meta.url));
  worker.unref();
  return {
    close() { void worker.terminate(); },
    query(date?: string) {
      return new Promise<Reply>((resolve, reject) => {
        const timer = setTimeout(fail, 45_000);
        function cleanup() {
          clearTimeout(timer);
          worker.off("exit", fail).off("error", fail).off("message", receive);
        }
        function fail() {
          cleanup();
          reject(new Error("웰스토리 연결 실패"));
        }
        function receive(reply: Reply | null) {
          if (!reply) return fail();
          cleanup();
          resolve(reply);
        }
        worker.once("error", fail).once("exit", fail).once("message", receive);
        worker.postMessage(date);
      });
    },
  };
}

export function dashboardAccount(folder: URL, discardDraft: () => void, start = startWorker) {
  const preference = new URL("dashboard-login.txt", folder);
  let worker: ReturnType<typeof startWorker> | undefined;
  let profile: Profile | null = null;
  let initial = true;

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

  async function query(date?: string) {
    try {
      worker ??= start();
      const result = await worker.query(date);
      profile = result.profile;
      return result;
    } catch (error) {
      clear();
      throw error;
    }
  }

  return {
    active,
    async update(action: string) {
      const auto = initial && (!existsSync(preference) || readFileSync(preference, "utf8") === "on");
      initial = false;
      if (action === "/logout") {
        clear();
        remember("off");
        return null;
      }
      if (action === "/login") {
        clear();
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
  };
}
