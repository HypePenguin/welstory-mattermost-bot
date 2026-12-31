import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import { join } from "node:path";
import { parseEnv, promisify } from "node:util";
import { gh, lastCheck, record, repository } from "./local.ts";
import { dashboardAccount } from "./account.ts";
import { manualSender } from "./manual.ts";
import { parseWebhookUrl } from "../src/mattermost.ts";
import { localSaved, readSaved, variable, sourceFor, lunch10 } from "../src/uploaded.ts";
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
const account = dashboardAccount(preferences, sender.discard);
let saved = localSaved();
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

async function previewToday() {
  const date = seoulDate();
  const { profile, menus } = await account.lunch(date);
  if (!menus) return { error: "설정한 식당을 웰스토리 즐겨찾기에서 확인하세요." };
  const settings = parseEnv(readFileSync(".env", "utf8"));
  const extra = await lunch10(date, settings.WELSTORY_RESTAURANT_ID?.trim() ?? "", saved);
  try {
    const hook = parseWebhookUrl(settings.MATTERMOST_WEBHOOK_URL ?? "");
    return { ...sender.prepare(date, menus, extra, hook), restaurant: profile.restaurant, source: sourceFor(saved, date) };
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

// Only cache dashboard previews. Scheduled and manual sends always request fresh data.
const floor10 = floor10Calendar();

async function status(force: boolean) {
  const [variables, history, task] = await Promise.all([
    github("actions/variables?per_page=100").catch(() => null),
    github("actions/workflows/lunch.yml/runs?per_page=5").catch(() => null),
    scheduler().catch(() => null),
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
  saved = current;
  const { results, status: gongjon } = await floor10(today, welstoryDates, restaurant, force, current);
  const calendar = [...results.keys()].sort().map(date => ({
    date, source: sourceFor(current, date),
    hasSnapshot: Object.hasOwn(days, date),
    cards: formatLunchMessage(date, days[date] ?? [], results.get(date)?.menu).attachments,
  }));
  const runs = (history?.workflow_runs ?? []).map((entry: WorkflowRun) => ({
    id: entry.id, time: entry.created_at, result: entry.conclusion,
    label: entry.event === "schedule" ? "예약 실행" :
      entry.event === "push" ? "배포 시 테스트" :
      entry.display_title.startsWith("점심봇 · ") ? entry.display_title.slice(6) : "수동 실행",
  }));
  return {
    today, calendar, gongjon, task, runs, sync: lastCheck("sync"),
    fallback: current.fallback && Object.keys(current.days).length > 0,
    uploadOnly: !current.fallback, remote10: Boolean(values[variable] || (variables && !Object.keys(current.days).length)),
    manual: lastCheck("manual"),
    github: Boolean(variables && history), enabled: values.LUNCH_SCHEDULE_ENABLED === "true",
    restaurant: values.WELSTORY_RESTAURANT_ID, repository,
  };
}

const server = createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' blob: https://*.welstory.com https://*.samsungwelstory.com; connect-src 'self'; base-uri 'none'");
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
    if (req.url === "/status" || req.url === "/status/refresh") {
      return void res.end(JSON.stringify(await status(req.url === "/status/refresh")));
    }
    const confirmation = req.headers["x-lunch-confirm"];
    const accountAction = ["/account", "/login", "/logout", "/refresh"].includes(req.url ?? "");
    if (!accountAction && !["/sync", "/preview-today", "/send-today", "/ocr", "/save-week"].includes(req.url ?? "")) {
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
        saved = localSaved();
        res.end(JSON.stringify({count}));
      } else if (accountAction) {
        res.end(JSON.stringify({ profile: await account.update(req.url!) }));
      } else if (!account.active()) {
        res.writeHead(401).end("{}");
      } else if (req.url === "/preview-today") {
        res.end(JSON.stringify(await previewToday()));
      } else if (req.url === "/send-today") {
        const result = await sender.send(typeof confirmation === "string" ? confirmation : "");
        if (result.message) {
          try { record("manual", true, result.message); }
          catch { result.message += " 로컬 기록을 저장하지 못했습니다."; }
        }
        res.end(JSON.stringify(result));
      } else {
        await run(process.execPath, ["scripts/sync.ts"], { windowsHide: true, timeout: 150000 });
        res.end(JSON.stringify({ message: "GitHub에 식단을 동기화했습니다." }));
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
