import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const repository = "https://github.com/pmh-only/welplan2.git";
const revision = "0c52f5c479b14775d55bf92e31c99ca1880f07b8";
const directory = ".welplan2";

function git(...args) {
  execFileSync("git", ["-C", directory, ...args], { stdio: "inherit" });
}

execFileSync("git", ["init", "--quiet", directory]);
git("fetch", "--depth=1", "--no-tags", repository, revision);
git("checkout", revision, "--", "tsconfig.base.json", "model", "impl/welstory_plus");

// npm links local workspaces by version, while upstream uses pnpm's workspace:*.
const model = JSON.parse(readFileSync(`${directory}/model/package.json`, "utf8"));
const manifest = `${directory}/impl/welstory_plus/package.json`;
const client = JSON.parse(readFileSync(manifest, "utf8"));
client.dependencies[model.name] = model.version;
writeFileSync(manifest, JSON.stringify(client, null, 2) + "\n");
