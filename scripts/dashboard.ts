import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import { join } from "node:path";
import { parseEnv, promisify } from "node:util";
import { gh, lastCheck, record, repository } from "./local.ts";
import { collect, emulatorStatus, readSnapshot } from "./sync.ts";
import { manualSender } from "./manual.ts";
import { parseWebhookUrl } from "../src/mattermost.ts";
import { localSaved, readSaved, variable, sourceFor, lunch10, multicampus } from "../src/uploaded.ts";
import { recognize, publishWeek, learn } from "./weekly.ts";
import { floor10Calendar } from "./floor10.ts";
import { formatLunchMessage, seoulDate, type LunchMenu } from "../src/menu.ts";

const run = promisify(execFile);
const token = randomUUID();
const html = readFileSync(new URL("../dashboard/index.html", import.meta.url), "utf8");
const icon = readFileSync(new URL("../dashboard/lunch.ico", import.meta.url));
const preferences = new URL("../.local/", import.meta.url);
const themeFile = new URL("theme.txt", preferences);
function theme() {
  try {
    const value = readFileSync(themeFile, "utf8").trim();
    if (value === "light" || value === "dark") return value;
  } catch { /* Follow system settings on first launch. */ }
  return "auto";
}
let busy = false;
let lastContact = Date.now();
const sender = manualSender();
let draft: (Awaited<ReturnType<typeof recognize>> & {id: string}) | undefined;

async function body(req: IncomingMessage, limit: number) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Error("용량 초과");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function previewMenu(date: string) {
  sender.discard();
  if (!/^\d{8}$/.test(date)) return { error: "식단 날짜를 선택하세요." };
  const settings = parseEnv(readFileSync(".env", "utf8"));
  const remote = await github("actions/variables?per_page=100");
  const values = Object.fromEntries(remote.variables.map(({ name, value }: { name: string; value: string }) => [name, value]));
  if (settings.WELSTORY_RESTAURANT_ID?.trim() !== multicampus || values.WELSTORY_RESTAURANT_ID !== multicampus) {
    return { error: "멀티캠퍼스 식당 설정을 확인하세요." };
  }
  const menus = values.LUNCH_MENU_CACHE ? readSnapshot(values.LUNCH_MENU_CACHE).days[date] ?? [] : [];
  const current = readSaved(values[variable]);
  const extra = lunch10(date, multicampus, current);
  try {
    const hook = parseWebhookUrl(settings.MATTERMOST_WEBHOOK_URL ?? "");
    return { ...sender.prepare(date, menus, extra, hook), restaurant: "멀티캠퍼스", source: sourceFor(current, date) };
  } catch {
    return { error: "이 PC의 Mattermost 웹훅 설정을 확인하세요." };
  }
}

async function github(endpoint: string) {
  const result = await run(gh, ["api", `repos/${repository}/${endpoint}`], {
    windowsHide: true, timeout: 20000, maxBuffer: 2_000_000,
  });
  return JSON.parse(result.stdout);
}

async function scheduler() {
  const command = [
    "$t = Get-ScheduledTask -TaskName WelstoryLunchBotSync -ErrorAction Stop",
    "$i = Get-ScheduledTaskInfo -InputObject $t",
    "@{enabled=$t.Settings.Enabled; next=$i.NextRunTime.ToString('yyyy-MM-ddTHH:mm:ss'); result=$i.LastTaskResult; running=($t.State -eq 'Running')} | ConvertTo-Json -Compress",
  ].join("; ");
  const result = await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command],
    { windowsHide: true, timeout: 12000 });
  return JSON.parse(result.stdout);
}

interface WorkflowRun {
  id: number;
  created_at: string;
  event: string;
  conclusion: string | null;
  display_title: string;
}

async function status() {
  const [variables, history, task, emulator] = await Promise.all([
    github("actions/variables?per_page=100").catch(() => null),
    github("actions/workflows/lunch.yml/runs?per_page=5").catch(() => null),
    scheduler().catch(() => null),
    emulatorStatus(),
  ]);
  const values = Object.fromEntries((variables?.variables ?? []).map(
    (item: { name: string; value: string }) => [item.name, item.value],
  ));
  const snapshot = JSON.parse(values.LUNCH_MENU_CACHE || "{}");
  const today = seoulDate();
  const days: Record<string, LunchMenu[]> = snapshot.restaurantId === values.WELSTORY_RESTAURANT_ID
    ? snapshot.days ?? {} : {};
  const restaurant = values.WELSTORY_RESTAURANT_ID ??
    parseEnv(readFileSync(".env", "utf8")).WELSTORY_RESTAURANT_ID?.trim() ?? "";
  const welstoryDates = Object.keys(days).sort();
  const current = values[variable] ? readSaved(values[variable]) : localSaved();
  const { dates, confirmed } = floor10Calendar(today, welstoryDates, restaurant, current);
  const calendar = dates.map(date => ({
    date, source: sourceFor(current, date),
    canSend: Boolean(days[date]?.length || (values[variable] && lunch10(date, restaurant, current))),
    hasSnapshot: Object.hasOwn(days, date),
    cards: formatLunchMessage(date, days[date] ?? [], lunch10(date, restaurant, current)).attachments,
  }));
  const runs = (history?.workflow_runs ?? []).map((entry: WorkflowRun) => ({
    id: entry.id, time: entry.created_at, result: entry.conclusion,
    label: entry.event === "schedule" ? "예약 실행" :
      entry.event === "push" ? "배포 시 테스트" :
      entry.display_title.startsWith("점심봇 · ") ? entry.display_title.slice(6) : "수동 실행",
  }));
  return {
    today, calendar, confirmed, task, runs, emulator, sync: lastCheck("sync"),
    remote10: Boolean(values[variable] || (variables && !Object.keys(current.days).length)),
    manual: lastCheck("manual"),
    github: Boolean(variables && history), enabled: values.LUNCH_SCHEDULE_ENABLED === "true",
    restaurant: values.WELSTORY_RESTAURANT_ID, repository,
  };
}

const server = createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' blob: https://*.welstory.com https://*.samsungwelstory.com https://raw.githubusercontent.com/HypePenguin/welstory-mattermost-bot/; connect-src 'self'; base-uri 'none'");
  if (req.url === "/lunch.ico" && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "image/x-icon" }).end(icon);
    return;
  }
  if (req.url === "/" && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
      .end(html.replace('data-theme="auto"', 'data-theme="' + theme() + '"'));
    return;
  }
  if (req.headers["x-lunch-key"] !== token || req.method !== "POST") {
    res.writeHead(403).end();
    return;
  }
  lastContact = Date.now();
  res.setHeader("Content-Type", "application/json");
  try {
    if (req.url === "/ping") return void res.end("{}");
    if (req.url === "/theme/light" || req.url === "/theme/dark") {
      mkdirSync(preferences, { recursive: true });
      writeFileSync(themeFile, req.url.slice(7));
      return void res.end("{}");
    }
    if (req.url === "/status") {
      return void res.end(JSON.stringify(await status()));
    }
    const confirmation = req.headers["x-lunch-confirm"];
    if (!["/emulator", "/preview-menu", "/send-menu", "/ocr", "/save-week"].includes(req.url ?? "")) {
      return void res.writeHead(404).end();
    }
    if (busy) return void res.writeHead(409).end();
    busy = true;
    try {
      if (req.url === "/ocr") {
        draft = undefined;
        draft = {id: randomUUID(), ...await recognize(await body(req, 8 * 1024 * 1024))};
        res.end(JSON.stringify(draft));
      } else if (req.url === "/save-week") {
        const week = JSON.parse((await body(req, 65536)).toString("utf8"));
        if (!draft || draft.id !== week.id) return void res.writeHead(409).end("{}");
        const count = await publishWeek(week);
        try { learn(draft.rows, week.rows); } catch { /* Optional local dictionary. */ }
        draft = undefined;
        sender.discard();
        res.end(JSON.stringify({count}));
      } else if (req.url === "/emulator") {
        sender.discard();
        res.end(JSON.stringify(await collect()));
      } else if (req.url === "/preview-menu") {
        res.end(JSON.stringify(await previewMenu((await body(req, 32)).toString("utf8"))));
      } else if (req.url === "/send-menu") {
        const result = await sender.send(typeof confirmation === "string" ? confirmation : "", (await body(req, 32)).toString("utf8"));
        if (result.message) {
          try { record("manual", true, result.message); }
          catch { result.message += " 로컬 기록을 저장하지 못했습니다."; }
        }
        res.end(JSON.stringify(result));
      }
    } finally {
      busy = false;
    }
  } catch {
    res.writeHead(502).end("{}");
  }
});

server.listen(0, "127.0.0.1", () => {
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("로컬 서버 시작 실패");
  const url = `http://127.0.0.1:${address.port}/#${token}`;
  const browser = [
    join(process.env["ProgramFiles(x86)"] || "", "Microsoft/Edge/Application/msedge.exe"),
    join(process.env.ProgramFiles || "", "Google/Chrome/Application/chrome.exe"),
  ].find(path => existsSync(path));
  if (!browser) throw new Error("Edge 또는 Chrome이 필요합니다.");
  spawn(browser, ["--app=" + url, "--window-size=1160,850"], { detached: true, stdio: "ignore" }).unref();
});

setInterval(() => {
  if (!busy && Date.now() - lastContact > 5 * 60_000) server.close();
}, 30_000).unref();
