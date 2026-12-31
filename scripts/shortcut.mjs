import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

if (process.platform !== "win32") throw new Error("Windows에서 실행하세요.");
// Link to the launcher in place. Never copy app files or credentials to the desktop.
const install = `
$ErrorActionPreference = "Stop"
$root = (Get-Location).Path
$target = (Get-Item -LiteralPath '점심봇 관제.exe').FullName
$icon = (Get-Item -LiteralPath 'dashboard/lunch.ico').FullName
$desktop = [Environment]::GetFolderPath("DesktopDirectory")
$path = Join-Path $desktop '점심봇 관제.lnk'
$shell = New-Object -ComObject WScript.Shell
$link = $shell.CreateShortcut($path)
$description = '점심봇 관제 · 웰스토리 식단과 Mattermost 전송'
if ((Test-Path -LiteralPath $path) -and $link.Description -ne $description -and $link.TargetPath -ne $target) {
  throw '같은 이름의 다른 바로가기가 있습니다.'
}
$link.TargetPath = $target
$link.WorkingDirectory = $root
$link.Arguments = ''
$link.Description = $description
$link.IconLocation = $icon + ',0'
$link.WindowStyle = 1
$link.Save()
$check = $shell.CreateShortcut($path)
if ($check.TargetPath -ne $target -or $check.WorkingDirectory -ne $root -or $check.Arguments) {
  throw '바로가기 연결 상태를 확인하세요.'
}
`;
execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", install], {
  cwd: fileURLToPath(new URL("../", import.meta.url)), windowsHide: true, stdio: "inherit",
});
console.log("바탕화면의 점심봇 관제 바로가기를 현재 설치 폴더에 연결했습니다.");
