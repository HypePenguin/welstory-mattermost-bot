import { parentPort } from "node:worker_threads";
import { checkLogin, rememberDenial } from "./local.ts";
import { sync, syncFailed } from "./sync.ts";
import { fetchLunch, WelstoryDenied } from "../src/welstory.ts";

// All interactive queries share this worker's in-memory session until logout.
parentPort!.on("message", async (action?: string) => {
  try {
    const session = await checkLogin();
    const { client, username, restaurant } = session;
    const profile = { username, restaurant: restaurant?.name, checkedAt: Date.now() };
    if (action === "sync") {
      try {
        await sync(session);
      } catch (error) {
        if (error instanceof WelstoryDenied) throw error;
        parentPort!.postMessage({ profile, syncError: syncFailed(error) });
        return;
      }
    } else if (action && restaurant) {
      const { menus } = await fetchLunch(client, restaurant.id, action);
      parentPort!.postMessage({ profile, menus });
      return;
    }
    parentPort!.postMessage({ profile });
  } catch (error) {
    if (action === "sync") syncFailed(error);
    else if (error instanceof WelstoryDenied) rememberDenial(error);
    parentPort!.postMessage(error instanceof WelstoryDenied ? { denied: true } : null);
  }
});
