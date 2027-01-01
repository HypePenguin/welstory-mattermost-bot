import { randomUUID } from "node:crypto";
import { formatLunchMessage, seoulDate, type GongjonMenu, type LunchMenu } from "../src/menu.ts";
import { postLunch, type LunchPost } from "../src/mattermost.ts";

// Keep the destination and the exact message on the server. The UI can only confirm once.
export function manualSender(request: typeof fetch = fetch, now = () => new Date()) {
  let pending: { id: string; date: string; createdOn: string; until: number; hook: URL; post: LunchPost } | undefined;
  let cooldown = 0;
  return {
    discard() { pending = undefined; },
    prepare(date: string, menus: LunchMenu[], extra: GongjonMenu | undefined, hook: URL) {
      pending = undefined;
      const time = now();
      const createdOn = seoulDate(time);
      const iso = date.slice(0, 4) + "-" + date.slice(4, 6) + "-" + date.slice(6);
      const parsed = Date.parse(iso + "T00:00:00Z");
      if (!/^\d{8}$/.test(date) || !Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 10) !== iso) {
        return { error: "식단 날짜를 확인하세요." };
      }
      if (time.getTime() < cooldown) return { error: "방금 전송을 시도했습니다. 채널을 확인하고 1분 뒤 다시 시도하세요." };
      if (!menus.length && !Object.values(extra ?? {}).some(items => items.some(item => item.trim()))) {
        return { error: "선택한 날짜에 등록된 중식이 없습니다." };
      }
      const post = formatLunchMessage(date, menus, extra, date !== createdOn);
      const id = randomUUID();
      pending = { id, date, createdOn, until: time.getTime() + 120_000, hook, post };
      return { id, date, testDate: date !== createdOn, cards: post.attachments };
    },
    async send(id: string, date: string) {
      const draft = pending;
      const time = now();
      if (!draft || draft.id !== id || draft.date !== date || draft.until <= time.getTime() || draft.createdOn !== seoulDate(time)) {
        return { error: "전송 확인이 만료되었거나 날짜가 다릅니다. 식단을 다시 조회하세요." };
      }
      pending = undefined;
      cooldown = time.getTime() + 60_000;
      try {
        await postLunch(draft.hook, draft.post, request);
        return { message: date.slice(0, 4) + "년 " + date.slice(4, 6) + "월 " + date.slice(6) + "일 식단을 Mattermost에 전송했습니다." };
      } catch {
        return { error: "전송 성공을 확인하지 못했습니다. 다시 보내기 전에 Mattermost 채널을 확인하세요." };
      }
    },
  };
}
