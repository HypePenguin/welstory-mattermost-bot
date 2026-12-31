import { randomUUID } from "node:crypto";
import { formatLunchMessage, seoulDate, type GongjonMenu, type LunchMenu } from "../src/menu.ts";
import { postLunch, type LunchPost } from "../src/mattermost.ts";

// Keep the destination and the exact message on the server. The UI can only confirm once.
export function manualSender(request: typeof fetch = fetch, now = () => new Date()) {
  let pending: { id: string; date: string; until: number; hook: URL; post: LunchPost } | undefined;
  let cooldown = 0;
  return {
    discard() { pending = undefined; },
    prepare(date: string, menus: LunchMenu[], extra: GongjonMenu | undefined, hook: URL) {
      pending = undefined;
      const time = now();
      if (date !== seoulDate(time)) return { error: "날짜가 바뀌었습니다. 오늘 식단을 다시 조회하세요." };
      if (time.getTime() < cooldown) return { error: "방금 전송을 시도했습니다. 채널을 확인하고 1분 뒤 다시 시도하세요." };
      if (!menus.length && !Object.values(extra ?? {}).some(items => items.some(item => item.trim()))) {
        return { error: "오늘 등록된 중식이 없어 전송하지 않습니다." };
      }
      const post = formatLunchMessage(date, menus, extra);
      const id = randomUUID();
      pending = { id, date, until: time.getTime() + 120_000, hook, post };
      return { id, date, cards: post.attachments };
    },
    async send(id: string) {
      const draft = pending;
      const time = now();
      if (!draft || draft.id !== id || draft.until <= time.getTime() || draft.date !== seoulDate(time)) {
        return { error: "전송 확인이 만료되었습니다. 오늘 식단을 다시 조회하세요." };
      }
      pending = undefined;
      cooldown = time.getTime() + 60_000;
      try {
        await postLunch(draft.hook, draft.post, request);
        return { message: "오늘 식단을 Mattermost에 전송했습니다." };
      } catch {
        return { error: "전송 성공을 확인하지 못했습니다. 다시 보내기 전에 Mattermost 채널을 확인하세요." };
      }
    },
  };
}
