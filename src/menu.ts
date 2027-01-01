import type { Attachment, LunchPost } from "./mattermost.ts";

export interface LunchMenu {
  name: string;
  parentName?: string;
  hallNo?: string;
  courseType?: string;
  components: readonly { name: string }[];
  imageUrl?: string;
}

const seoulCalendar = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function seoulDate(now = new Date()): string {
  const { year, month, day } = Object.fromEntries(
    seoulCalendar.formatToParts(now).map(({ type, value }) => [type, value]),
  );
  return `${year}${month}${day}`;
}

function markdown(value: string): string {
  return value
    .replace(/\s+/gu, " ")
    .trim()
    .replace(/@/gu, "＠")
    .replace(/[\\<>*_\x60[\]~]/gu, "\\$&");
}

function displayDate(date: string): string {
  const year = date.slice(0, 4);
  const month = date.slice(4, 6);
  const day = date.slice(6);
  const weekday = new Date(`${year}-${month}-${day}T00:00:00Z`).getUTCDay();
  return `${year}년 ${month}월 ${day}일 (${"일월화수목금토"[weekday]})`;
}

export const photoRoot = "https://raw.githubusercontent.com/HypePenguin/welstory-mattermost-bot/";

export function photoUrl(value?: string): string | undefined {
  if (!value || !URL.canParse(value)) return;
  if (value.startsWith(photoRoot) &&
      /^[0-9a-f]{40}\/\d{8}-(BB|CC)-[0-9a-f]{24}\.jpg$/.test(value.slice(photoRoot.length))) return value;
  const url = new URL(value);
  if (!/^https?:$/.test(url.protocol) || url.username || url.password ||
      !/(^|\.)(samsungwelstory|welstory)\.com$/.test(url.hostname)) return;
  url.protocol = "https:";
  return url.href;
}

function welstoryCard(menu: LunchMenu): Attachment {
  const code = menu.courseType;
  let title = `🍽️ 20층 삼성웰스토리 | ${menu.parentName || code || "중식"}`;
  if (code === "BB") title = "🍚 20층 삼성웰스토리 | A:한식";
  if (code === "CC") title = "🍴 20층 삼성웰스토리 | B:일품";

  const dishes = [...new Set(menu.components.map(({ name }) => markdown(name)).filter(Boolean))];
  const main = markdown(menu.name) || dishes[0] || "메뉴명 미등록";
  const sides = dishes.filter(name => name !== main).join(" · ");
  return {
    title,
    color: "#0072BC",
    fallback: `${title} — ${main}`,
    text: [`**${main}**`, sides].filter(Boolean).join("\n"),
    image_url: photoUrl(menu.imageUrl),
    footer: "Samsung Welstory",
  };
}

const categories = { 도시락: "🍱", 샌드위치: "🥪", 샐러드: "🥗" };
export type GongjonMenu = Partial<Record<keyof typeof categories, string[]>>;

function gongjonCard(menu: GongjonMenu, testDate: boolean): Attachment {
  const lines: string[] = [];
  for (const name of Object.keys(categories) as (keyof typeof categories)[]) {
    const dishes = menu[name]?.map(markdown).filter(Boolean).join(" · ");
    if (dishes) lines.push(`${categories[name]} **${name}:** ${dishes}`);
  }
  const title = "🏢 10층 공존식단";
  const text = lines.join("\n") || (testDate ? "*메뉴 정보 없음*" : "*오늘 메뉴 정보 없음*");
  return { title, text, color: "#F39C12", fallback: `${title} — ${text}` };
}

export function formatLunchMessage(
  date: string,
  menus: readonly LunchMenu[],
  gongjon: GongjonMenu = {},
  testDate = false,
): LunchPost {
  const courses = menus.toSorted((a, b) => (a.courseType ?? "").localeCompare(b.courseType ?? ""));
  return {
    text: `### 🍽️ ${testDate ? "싸밥 (테스트)" : "오늘의 싸밥"}\n📅 **${displayDate(date)}**`,
    attachments: [...courses.map(welstoryCard), gongjonCard(gongjon, testDate)],
  };
}

export function preview(message: LunchPost): string {
  const blocks = message.attachments.map(card =>
    [card.title, card.text, card.image_url, card.footer].filter(Boolean).join("\n"),
  );
  return [message.text, ...blocks].join("\n\n");
}
