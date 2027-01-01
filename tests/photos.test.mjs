import test from "node:test";
import assert from "node:assert/strict";
import { publishPhotos, photoPath } from "../scripts/photos.ts";
import { photoUrl, photoRoot, formatLunchMessage } from "../src/menu.ts";

const jpeg = Buffer.concat([Buffer.from("ffd8ffe0","hex"), Buffer.alloc(3000), Buffer.from("ffd9","hex")]).toString("base64");
const date = "20270104";
const version = "a".repeat(40);
const shots = { [date]: { BB: jpeg } };
const info = { full_name: "HypePenguin/welstory-mattermost-bot", id: 1519280508, private: false };
const url = photoRoot + version + "/" + photoPath(date, "BB", jpeg);

test("Only HTTPS photos pinned to this repository and known meal file paths are allowed", () => {
  assert.equal(photoUrl(url), url);
  for (const bad of [url + "?secret=1", url.replace("HypePenguin", "other"), url.replace(version, "main"),
    url.replace("https:", "http:"), url.replace(".jpg", ".svg"), url.replace("BB","DD")]) {
    assert.equal(photoUrl(bad), undefined);
  }
  assert.equal(photoPath(date, "BB", "not-a-picture"), undefined);
  assert.equal(photoPath(date, "../", jpeg), undefined);
});

test("Publish a crop once, keep the other course and use the pinned image on the card", async () => {
  const days = { [date]: [{ courseType: "BB", name: "국", components: [] },
    { courseType: "CC", name: "면", components: [], imageUrl: "https://img.welstory.com/noodle.jpg" }] };
  const requests = [];
  const api = async (path, method, data) => {
    requests.push(path);
    if (!path) return info;
    if (path.includes("matching-refs")) return [];
    if (path === "/git/refs") {
      assert.equal(data.ref, "refs/heads/menu-photos");
      return { object: { sha: version } };
    }
    assert.equal(method, "POST");
    if (path === "/git/blobs") assert.equal(data.content, jpeg);
    if (path === "/git/trees") assert.equal(data.tree[0].path, photoPath(date, "BB", jpeg));
    return { sha: version };
  };
  assert.equal(await publishPhotos(days, shots, api), 1);
  const post = formatLunchMessage(date, days[date]);
  assert.equal(post.attachments[0].image_url, url);
  assert.equal(post.attachments[1].image_url, "https://img.welstory.com/noodle.jpg");
  requests.length = 0;
  await publishPhotos(days, shots, api);
  assert.deepEqual(requests, []);
});

test("Do not overwrite existing images on upload failure or unrelated repository", async () => {
  const days = { [date]: [{ courseType: "BB", imageUrl: "old" }] };
  await assert.rejects(publishPhotos(days, shots, async () => ({ ...info, id: 0 })));
  await assert.rejects(publishPhotos(days, shots, async path => {
    if (!path) return info;
    if (path.includes("matching-refs")) return [];
    throw Error("unavailable");
  }));
  assert.equal(days[date][0].imageUrl, "old");
});

test("Repopulate an empty photo branch without using the missing empty tree as a base", async () => {
  const empty = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
  const old = "b".repeat(40);
  const days = { [date]: [{ courseType: "BB" }] };
  const calls = [];
  await publishPhotos(days, shots, async (path, method, data) => {
    if (!path) return info;
    if (path.includes("matching-refs")) return [{ ref: "refs/heads/menu-photos", object: { sha: old } }];
    if (path.endsWith("/" + old)) return { tree: { sha: empty } };
    if (path.endsWith("/trees")) calls.push(data.base_tree);
    if (path.endsWith("/commits")) calls.push(data.parents);
    if (method === "PATCH") {
      calls.push([path, data.force]);
      return { object: { sha: version } };
    }
    return { sha: version };
  });
  assert.deepEqual(calls, [undefined, [old], ["/git/refs/heads/menu-photos", false]]);
  assert.equal(days[date][0].imageUrl, url);
});
