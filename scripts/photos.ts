import { createHash } from "node:crypto";
import { photoRoot, photoUrl, type LunchMenu } from "../src/menu.ts";
import { repository } from "./local.ts";

export type Photos = Record<string, Record<string, string>>;
type Days = Record<string, LunchMenu[]>;
type Api = (path: string, method?: "POST" | "PATCH", data?: object) => Promise<any>;
const branch = "menu-photos";

function id(value: unknown): string {
  if (typeof value !== "string" || !/^[0-9a-f]{40}$/.test(value)) throw Error("Git 응답 확인 필요");
  return value;
}

export function photoPath(date: string, code: string, jpeg: string) {
  if (!/^\d{8}$/.test(date) || !/^(BB|CC)$/.test(code) || jpeg.length > 300000) return;
  const bytes = Buffer.from(jpeg, "base64");
  if (bytes.length < 2500 || bytes.toString("base64") !== jpeg ||
      !bytes.subarray(0, 4).equals(Buffer.from([255, 216, 255, 224])) ||
      bytes.readUInt16BE(bytes.length - 2) !== 0xffd9) return;
  const digest = createHash("sha256").update(bytes).digest("hex").slice(0, 24);
  return date + "-" + code + "-" + digest + ".jpg";
}

// Write only re-encoded crops, on a separate branch. Never stage the working tree.
export async function publishPhotos(days: Days, photos: Photos, api: Api) {
  const jobs: { path: string; jpeg: string; menu: LunchMenu }[] = [];
  let count = 0;
  for (const [date, row] of Object.entries(photos)) {
    for (const [code, jpeg] of Object.entries(row)) {
      const menu = days[date]?.find(m => m.courseType === code);
      const path = photoPath(date, code, jpeg);
      if (!menu || !path) continue;
      count++;
      if (menu.imageUrl?.startsWith(photoRoot) && photoUrl(menu.imageUrl)?.endsWith("/" + path)) continue;
      jobs.push({ path, jpeg, menu });
    }
  }
  if (!jobs.length) return count;

  const info = await api("");
  if (info.private !== false || info.id !== 1519280508 || info.full_name !== repository) {
    throw Error("공개 사진 저장소 확인 필요");
  }
  const refs = await api("/git/matching-refs/heads/" + branch);
  const ref = refs.find((r: {ref: string}) => r.ref === "refs/heads/" + branch);
  const parent = ref && id(ref.object.sha);
  const base = parent ? id((await api("/git/commits/" + parent)).tree.sha) : undefined;
  const tree = [];
  for (const { path, jpeg } of jobs) {
    const blob = await api("/git/blobs", "POST", { encoding: "base64", content: jpeg });
    tree.push({ path, type: "blob", mode: "100644", sha: id(blob.sha) });
  }
  // GitHub may not have an addressable tree object for an empty branch.
  const emptyTree = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
  const next = id((await api("/git/trees", "POST", { base_tree: base === emptyTree ? undefined : base, tree })).sha);
  let revision = parent;
  if (next !== base) {
    const author = { name: "HypePenguin", email: "144550420+HypePenguin@users.noreply.github.com" };
    revision = id((await api("/git/commits", "POST", {
      message: "Update Multicampus lunch photos", tree: next, parents: parent ? [parent] : [],
      author, committer: author,
    })).sha);
    const result = parent
      ? await api("/git/refs/heads/" + branch, "PATCH", { sha: revision, force: false })
      : await api("/git/refs", "POST", { ref: "refs/heads/" + branch, sha: revision });
    if (result.object.sha !== revision) throw Error("사진 브랜치 확인 필요");
  }
  for (const { menu, path } of jobs) menu.imageUrl = photoRoot + id(revision) + "/" + path;
  return count;
}
