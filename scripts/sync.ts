import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseEnv, isDeepStrictEqual } from "node:util";
import { seoulDate, type LunchMenu } from "../src/menu.ts";
import { multicampus } from "../src/uploaded.ts";
import { gh, record, repository } from "./local.ts";
import { publishPhotos, type Photos } from "./photos.ts";

type Days = Record<string, LunchMenu[]>;
type Snapshot = { restaurantId: string; days: Days };
class CollectionError extends Error {}

function run(file: string, args: string[], timeout: number, input?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(file, args, { timeout, windowsHide: true, maxBuffer: 6_000_000 },
      (err, stdout) => err ? reject(err) : resolve(stdout));
    child.stdin?.on("error", () => {});
    child.stdin?.end(input);
  });
}

async function android(action: "collect" | "status") {
  const python = fileURLToPath(new URL("../.local/ocr/Scripts/python.exe", import.meta.url));
  const script = fileURLToPath(new URL("./android_menu.py", import.meta.url));
  try {
    const raw = await run(python, ["-I", "-X", "utf8", script, action], action === "status" ? 12000 : 600000);
    return JSON.parse(raw) as { error?: string; running?: boolean; foreground?: boolean; days?: Days; photos?: Photos };
  } catch {
    throw new CollectionError("에뮬레이터 연결과 PC의 Python 설치를 확인하세요.");
  }
}

export function emulatorStatus() {
  return android("status").catch(() => ({ error: "Android 연결 확인 필요" }));
}

export function readSnapshot(raw: string): Snapshot {
  const saved = JSON.parse(raw);
  if (saved.restaurantId !== multicampus || !saved.days || Array.isArray(saved.days) ||
      typeof saved.days !== "object" || Object.entries(saved.days).some(([date, rows]) =>
        !/^\d{8}$/.test(date) || !Array.isArray(rows))) {
    throw new CollectionError("기존 20층 식단의 식당과 날짜를 확인하세요.");
  }
  return saved;
}

export function mergeMenus(saved: Snapshot, incoming: Days, now = new Date()) {
  const days = { ...saved.days };
  const allowed = new Set<string>();
  for (let i = 0; i < 9; i++) {
    const date = new Date(+now + i * 86400000);
    if (![0, 6].includes(new Date(+date + 32400000).getUTCDay())) allowed.add(seoulDate(date));
  }
  if (saved.restaurantId !== multicampus || [...allowed].some(day => !Array.isArray(incoming[day]))) {
    throw new CollectionError("평일 식단을 모두 확인하지 못했습니다. 앱의 달력을 확인하세요.");
  }
  let count = 0;
  for (const [date, rows] of Object.entries(incoming)) {
    const previous = days[date] ?? [];
    const codes = new Set(rows.map(row => row.courseType));
    if (!allowed.has(date) || codes.size !== rows.length || rows.some(row =>
      !["BB", "CC"].includes(row.courseType ?? "") || !row.name || row.components.length < 2 ||
      row.components[0].name !== row.name || row.components.some(item => !item.name.trim()))) {
      throw new CollectionError("조회한 날짜 또는 코너 정보가 불완전합니다.");
    }
    if (previous.some(row => !codes.has(row.courseType))) {
      throw new CollectionError(date + " 기존 식단에 있던 코너가 보이지 않아 저장을 중단했습니다.");
    }
    count += rows.length;
    days[date] = rows.map(row => {
      const old = previous.find(item => item.courseType === row.courseType && item.name === row.name);
      if (!old) return row;
      if (isDeepStrictEqual(old.components.map(item => item.name.trim()), row.components.map(item => item.name))) return { ...old };
      return old.imageUrl ? { ...row, imageUrl: old.imageUrl } : row;
    });
  }
  // Retain recent history without growing the Actions variable indefinitely.
  const cutoff = seoulDate(new Date(+now - 7 * 86400000));
  for (const date of Object.keys(days)) if (date < cutoff) delete days[date];
  return { snapshot: { restaurantId: multicampus, days }, count };
}

export async function saveCollection(cli: string, days: Days, photos: Photos = {}) {
  const api = async (path = "", method?: "POST" | "PATCH", data?: object) => {
    const args = ["api", "repos/" + repository + path];
    if (method) args.push("--method", method, "--input", "-");
    return JSON.parse(await run(cli, args, 30000, data && JSON.stringify(data)));
  };
  const info = await api();
  if (info.id !== 1519280508 || info.full_name !== repository ||
      (await api("/actions/variables/WELSTORY_RESTAURANT_ID")).value !== multicampus) {
    throw new CollectionError("저장소와 식당 설정을 확인하세요.");
  }
  const read = async () => readSnapshot((await api("/actions/variables/LUNCH_MENU_CACHE")).value);
  const before = await read();
  const { snapshot, count } = mergeMenus(before, days);
  let captured = 0;
  let warning = "";
  try {
    captured = await publishPhotos(snapshot.days, photos, api);
  } catch {
    warning = " · 사진 업로드 실패, 기존 사진 유지";
  }
  const changed = !isDeepStrictEqual(snapshot, before);
  if (changed) {
    if (!isDeepStrictEqual(await read(), before)) throw new CollectionError("다른 작업에서 식단을 변경했습니다. 다시 수집하세요.");
    await run(cli, ["variable", "set", "LUNCH_MENU_CACHE", "--repo", repository], 20000, JSON.stringify(snapshot));
    if (!isDeepStrictEqual(await read(), snapshot)) throw new CollectionError("GitHub 저장 결과를 다시 확인하세요.");
  }
  return "20층 평일 " + Object.keys(days).length + "일 · 메뉴 " + count + "개 · 사진 " +
    captured + "/" + count + "장 " + (changed ? "저장 완료" : "확인 완료 · 변경 없음") + warning;
}

export async function collect(cli = gh) {
  try {
    const settings = parseEnv(readFileSync(new URL("../.env", import.meta.url), "utf8"));
    if (settings.WELSTORY_RESTAURANT_ID?.trim() !== multicampus) {
      throw new CollectionError("멀티캠퍼스 식당 설정을 확인하세요.");
    }
    const app = await android("collect");
    if (!app.days) throw new CollectionError(app.error || "앱 식단을 확인할 수 없습니다.");
    const message = await saveCollection(cli, app.days, app.photos);
    record("sync", true, message);
    return { message };
  } catch (cause) {
    const error = cause instanceof CollectionError ? cause.message : "20층 식단을 저장하지 못했습니다. GitHub 연결과 설정을 확인하세요.";
    record("sync", false, error);
    return { error };
  }
}

if (import.meta.main) {
  const result = await collect(process.argv[2] || gh);
  if (result.error) {
    console.error(result.error);
    process.exitCode = 1;
  } else console.log(result.message);
}
