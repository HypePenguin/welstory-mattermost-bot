import { execFile } from "node:child_process";
import { readFileSync, writeFileSync, existsSync, renameSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { columns, localFile, readSaved, validateMenu, variable, type Saved } from "../src/uploaded.ts";
import { seoulDate, type GongjonMenu } from "../src/menu.ts";
import { gh, repository } from "./local.ts";

const corrections = new URL("../.local/ocr-words.json", import.meta.url);
const python = fileURLToPath(new URL("../.local/ocr/Scripts/python.exe", import.meta.url));
const dayMs = 86400000;
type Line = [string, number];
type Row = {labels: Line[]; cells: Line[][]};
export type Week = {monday: string; rows: GongjonMenu[]; fallback: boolean};

function run(file: string, args: string[], input?: Buffer | string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(file, args, {timeout: 35000, windowsHide: true, maxBuffer: 2_000_000},
      (error, stdout) => error ? reject(Error("처리 실패")) : resolve(stdout));
    child.stdin?.on("error", () => {});
    child.stdin?.end(input);
  });
}

export function inferMonday(rows: Row[], today = seoulDate()) {
  const votes = new Map<string, number>();
  rows.forEach(({ labels }, i) => {
    const match = labels[0]?.[0].match(/^(\d{1,2})[./-](\d{1,2})$/);
    if (!match) return;
    const year = Number(today.slice(0,4));
    for (const y of [year-1, year, year+1]) {
      const d = new Date(Date.UTC(y, Number(match[1])-1, Number(match[2])));
      if (d.getUTCDay() !== i+1 || d.getUTCDate() !== Number(match[2]) || d.getUTCMonth()+1 !== Number(match[1])) continue;
      const monday = new Date(+d - i*dayMs).toISOString().slice(0,10);
      votes.set(monday, (votes.get(monday) ?? 0) + 1);
    }
  });
  const candidates = [...votes].sort((a,b) => b[1]-a[1]);
  return candidates[0]?.[1] >= 2 && candidates[0][1] !== candidates[1]?.[1] ? candidates[0][0] : "";
}

function dictionary(): Record<string,string> {
  return existsSync(corrections) ? JSON.parse(readFileSync(corrections,"utf8")) : {};
}

export async function recognize(picture: Buffer) {
  const raw: Row[] = JSON.parse(await run(python, ["-I", "-X", "utf8", "scripts/meal_ocr.py"], picture));
  const words = dictionary();
  const uncertain: string[] = [];
  const rows = raw.map(({cells}, i) => {
    const menu: GongjonMenu = {};
    cells.forEach((cell, j) => {
      const key = columns[j];
      if (cell.some(([word, score]) => score < .96 && !Object.hasOwn(words,word))) uncertain.push(i + "-" + j);
      if (cell.length) menu[key] = cell.map(([word]) => Object.hasOwn(words,word) ? words[word] : word);
    });
    return menu;
  });
  if (!rows.some(row => Object.keys(row).length)) throw Error("식단 항목 인식 실패");
  return {monday: inferMonday(raw), rows, uncertain};
}

export function mergeWeek(current: Saved, week: Week, today = seoulDate()) {
  const start = Date.parse(week.monday + "T00:00:00Z");
  if (!Number.isFinite(start) || new Date(start).toISOString().slice(0,10) !== week.monday ||
      new Date(start).getUTCDay() !== 1 || !Array.isArray(week.rows) || week.rows.length !== 5 ||
      typeof week.fallback !== "boolean") throw Error("주간 식단 형식 오류");
  const days = Object.fromEntries(Object.entries(current.days).filter(([date]) => date >= today));
  let count = 0;
  for (let i=0; i<5; i++) {
    const key = new Date(start+i*dayMs).toISOString().slice(0,10).replaceAll("-","");
    days[key] = validateMenu(week.rows[i]);
    if (Object.keys(days[key]).length) count++;
  }
  if (!count) throw Error("비어 있는 주간 식단");
  const payload = JSON.stringify({ days, fallback: week.fallback });
  if (Buffer.byteLength(payload) >= 48000) throw Error("식단 용량 초과");
  return {payload, count};
}

export function learn(before: GongjonMenu[], after: GongjonMenu[]) {
  const entries = new Map(Object.entries(dictionary()));
  before.forEach((row,i) => {
    for (const key of columns) {
      const prev = row[key] ?? [], next = after[i][key] ?? [];
      if (prev.length !== next.length) continue;
      prev.forEach((word,j) => {
        if (word.length >= 3 && word !== next[j] && Math.abs(word.length-next[j].length) <= 2) {
          entries.set(word,next[j]);
        }
      });
    }
  });
  writeFileSync(corrections, JSON.stringify(Object.fromEntries([...entries].slice(-1000))));
}

async function remoteSaved() {
  const variables = JSON.parse(await run(gh, ["api", "repos/"+repository+"/actions/variables?per_page=100"]));
  if (!Array.isArray(variables.variables) || variables.total_count > 100) throw Error("변수 조회 실패");
  return variables.variables.find((item: {name:string}) => item.name === variable)?.value ?? "";
}

export async function publishWeek(week: Week) {
  const repo = JSON.parse(await run(gh, ["api","repos/"+repository]));
  if (repo.id !== 1519280508 || !repo.private) throw Error("저장소 정보 확인 필요");
  const {payload, count} = mergeWeek(readSaved(await remoteSaved()), week);
  await run(gh, ["variable","set",variable,"--repo",repository], payload);
  if (await remoteSaved() !== payload) throw Error("저장 결과 확인 실패");
  mkdirSync(new URL(".",localFile), {recursive:true});
  const tmp = new URL("floor10-" + process.pid + ".tmp",localFile);
  writeFileSync(tmp, payload);
  renameSync(tmp,localFile);
  return count;
}
