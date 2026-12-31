import { parentPort } from "node:worker_threads";
import { checkLogin } from "./local.ts";
import { fetchLunch } from "../src/welstory.ts";

// The Welstory library caches sessions per process/thread. Terminating this worker
// releases the dashboard's token cache without affecting the Windows task.
parentPort!.on("message", async (date?: string) => {
  try {
    const { client, username, restaurant } = await checkLogin();
    const profile = { username, restaurant: restaurant?.name, checkedAt: Date.now() };
    if (date && restaurant) {
      const { menus } = await fetchLunch(client, restaurant.id, date);
      parentPort!.postMessage({ profile, menus });
    } else {
      parentPort!.postMessage({ profile });
    }
  } catch {
    parentPort!.postMessage(null);
  }
});
