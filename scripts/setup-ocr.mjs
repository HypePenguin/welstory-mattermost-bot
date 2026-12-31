import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const python = ".local/ocr/Scripts/python.exe";
const options = {stdio: "inherit", windowsHide: true};
if (!existsSync(python)) execFileSync("python", ["-m", "venv", ".local/ocr"], options);
execFileSync(python, ["-m", "pip", "install", "--only-binary=:all:", "numpy==2.6.0",
  "pillow==13.0.0", "onnxruntime==1.32.0", "PyYAML==6.0.5"], options);

const base = "https://huggingface.co/PaddlePaddle/korean_PP-OCRv5_mobile_rec_onnx/resolve/5c6f574b8e2230adf4287b33e736d71b9fabd28e";
const hash = data => createHash("sha256").update(data).digest("hex");
mkdirSync(".local/model", {recursive: true});
for (const [file, digest] of Object.entries({
  "inference.onnx": "92f0b7785e64fc9090106a241cf4c1eb97472824558272751b88a2a4476d3a08",
  "inference.yml": "f757fa1c40e99edcf27e9cce879b93eb2a51fa46f5ef39095689b8c37dd75998"
})) {
  const path = ".local/model/" + file;
  if (existsSync(path) && hash(readFileSync(path)) === digest) continue;
  const response = await fetch(base + "/" + file, {signal: AbortSignal.timeout(120000)});
  if (!response.ok) throw Error("모델 다운로드 실패 " + response.status);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (hash(bytes) !== digest) throw Error("모델 검증 실패 " + file);
  writeFileSync(path, bytes);
}
console.log("10층 식단 OCR 설치 확인 완료");
