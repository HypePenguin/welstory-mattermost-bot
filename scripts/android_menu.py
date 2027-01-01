"""Read only the official Welstory+ app's visible Multicampus lunch cards."""
from datetime import datetime, timedelta, timezone
from io import BytesIO
from pathlib import Path
import json
import msvcrt
import os
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

from PIL import Image

SDK = Path(os.environ.get("ANDROID_HOME") or os.environ.get("ANDROID_SDK_ROOT")
           or Path(os.environ["LOCALAPPDATA"]) / "Android" / "Sdk")
AVD = "LunchBot_API35"
PACKAGE = "com.welstory.welplus"
KST = timezone(timedelta(hours=9))
ROOT = Path(__file__).resolve().parents[1]
LOGIN = "웰스토리플러스에서 로그인 후 멀티캠퍼스 홈을 열어 주세요."
LAYOUT = "멀티캠퍼스 홈의 날짜와 점심 표시를 확인하세요. 팝업이 있으면 닫아 주세요."


class Problem(Exception):
    pass


def adb(*args, binary=False):
    result = subprocess.run([SDK / "platform-tools/adb.exe", *args], capture_output=True,
                            check=True, timeout=18, creationflags=subprocess.CREATE_NO_WINDOW)
    return result.stdout if binary else result.stdout.decode("utf8", "replace").strip()


def device():
    for serial in re.findall(r"^(emulator-\d+)\s+device\b", adb("devices"), re.M):
        if adb("-s", serial, "emu", "avd", "name").splitlines()[:1] == [AVD]:
            return serial
    return None


def connect(start):
    serial = device()
    if not serial and not start:
        return None
    if not serial:
        folder = SDK / "emulator"
        flags = subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP
        subprocess.Popen([folder / "emulator.exe", "-avd", AVD, "-no-boot-anim",
                          "-no-audio", "-no-metrics", "-no-snapshot-load", "-gpu", "software"],
                         cwd=folder, env={**os.environ, "ANDROID_HOME": str(SDK), "ANDROID_SDK_ROOT": str(SDK)},
                         stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                         stderr=subprocess.DEVNULL, creationflags=flags)
    for _ in range(75 if start else 1):
        if serial and adb("-s", serial, "shell", "getprop", "sys.boot_completed") == "1":
            return serial
        if not start:
            raise Problem("에뮬레이터 부팅 중입니다.")
        time.sleep(2)
        serial = device()
    raise Problem("LunchBot_API35 부팅을 확인할 수 없습니다.")


def bounds(node):
    return tuple(map(int, re.findall(r"\d+", node.get("bounds", ""))))


def center(node):
    x, y, right, bottom = bounds(node)
    return (x + right) // 2, (y + bottom) // 2


def label(node):
    return (node.get("text") or node.get("content-desc") or "").strip()


def selected(node, image):
    # WebView does not expose selected=true. The active chip is #ebebeb on #f8f8f8.
    x, y, right, bottom = bounds(node)
    if right <= x or bottom <= y:
        return False
    patch = image.crop((x, y, right, bottom)).convert("RGB")
    return sum(n for n, color in patch.getcolors(patch.width * patch.height)
               if color == (235, 235, 235)) > patch.width * patch.height * .45


def parse_cards(nodes):
    result = {}
    for node in nodes:
        text = label(node)
        if not re.search(r"[A-Z]\s*[:：]|kcal|즐겨찾기", text, re.I):
            continue
        match = re.fullmatch(r"(.+?)\s+즐겨찾기에?서?\s+(?:추가|삭제|해제)\s+(A:한식|B:일품)\s+"
                             r"[\d,]+\s*kcal\s+\1\s+(.+)", text)
        if not match:
            raise Problem("메뉴 구성을 확인할 수 없습니다. 앱에서 리스트형 보기를 선택하세요.")
        code = {"A:한식": "BB", "B:일품": "CC"}[match[2]]
        items = [item.strip() for item in match[3].split(",")]
        if (code in result or len(items) < 2 or not all(items)
                or any(v in text for v in ("...", "…", "://", "@"))):
            raise Problem("코너 또는 반찬 목록이 불완전합니다.")
        result[code] = {"courseType": code, "name": items[0],
                        "components": [{"name": item} for item in items]}
    return [result[k] for k in sorted(result)]


class Reader:
    def __init__(self, serial):
        self.serial = serial

    def run(self, *args, **options):
        return adb("-s", self.serial, *args, **options)

    def foreground(self):
        output = self.run("shell", "dumpsys", "window", "displays")
        return any("mCurrentFocus=" in line and PACKAGE + "/" in line for line in output.splitlines())

    def open(self):
        if not self.run("shell", "pm", "path", PACKAGE).startswith("package:"):
            raise Problem("에뮬레이터에 웰스토리플러스가 설치되어 있지 않습니다.")
        self.run("shell", "input", "keyevent", "KEYCODE_WAKEUP")
        if not self.foreground():
            activity = self.run("shell", "cmd", "package", "resolve-activity", "--brief",
                                "-a", "android.intent.action.MAIN", "-c",
                                "android.intent.category.LAUNCHER", PACKAGE).splitlines()[-1]
            if not activity.startswith(PACKAGE + "/"):
                raise Problem(LOGIN)
            self.run("shell", "am", "start", "-a", "android.intent.action.MAIN",
                     "-c", "android.intent.category.LAUNCHER", "-n", activity)
            time.sleep(2)

    def home(self, attempts=4):
        for _ in range(attempts):
            if self.foreground():
                xml = self.run("exec-out", "uiautomator", "dump", "/dev/tty")
                if "<hierarchy" in xml and "</hierarchy>" in xml:
                    root = ET.fromstring(xml[xml.index("<hierarchy"):xml.index("</hierarchy>")+12])
                    nodes = [n for n in root.iter("node") if n.get("package") == PACKAGE]
                    if any(n.get("password") == "true" or label(n) == "로그인" for n in nodes):
                        raise Problem(LOGIN)
                    if any(label(n) == "오늘의메뉴" for n in nodes):
                        self.buttons = [n for n in nodes if n.get("class") == "android.widget.Button"
                                        and n.get("enabled") == "true"]
                        self.nodes = nodes
                        return
            time.sleep(.7)
        raise Problem(LOGIN)

    def button(self, name):
        matches = [n for n in self.buttons if label(n) == name]
        if len(matches) != 1:
            raise Problem(LAYOUT)
        return matches[0]

    def picture(self):
        if not self.foreground():
            raise Problem(LOGIN)
        return Image.open(BytesIO(self.run("exec-out", "screencap", "-p", binary=True)))

    def tap(self, node):
        x, y = center(node)
        if not x or not y or not self.foreground():
            raise Problem(LAYOUT)
        self.run("shell", "input", "tap", str(x), str(y))
        time.sleep(.65)
        self.home()

    def calendar(self, today):
        dates = [n for n in self.buttons if re.fullmatch(r"(오늘|[월화수목금토일]) (?:\d+\.)?\d+", label(n))]
        anchors = [i for i, n in enumerate(dates) if label(n).startswith("오늘 ")]
        if len(anchors) != 1:
            raise Problem("앱에서 오늘 날짜를 확인할 수 없습니다. 홈을 새로 열어 주세요.")
        result = {}
        for i, node in enumerate(dates):
            day = today + timedelta(days=i - anchors[0])
            week, number = label(node).split()
            if ((day != today and week != "월화수목금토일"[day.weekday()])
                    or number not in (str(day.day), f"{day.month}.{day.day}")):
                raise Problem("에뮬레이터와 한국 날짜가 일치하지 않습니다.")
            result[day] = node
        return result

    def reveal(self, today, day):
        for _ in range(6):
            calendar = self.calendar(today)
            if day not in calendar:
                return False
            node = calendar[day]
            visible = [(d, n) for d, n in calendar.items() if center(n)[0]]
            if len(visible) < 4:
                raise Problem(LAYOUT)
            width = max(bounds(n)[2] - bounds(n)[0] for _, n in visible)
            if bounds(node)[2] - bounds(node)[0] >= width * .88:
                return True
            start, end = visible[-2][1], visible[1][1]
            if day <= visible[0][0]:
                start, end = end, start
            if not self.foreground():
                raise Problem(LOGIN)
            self.run("shell", "input", "swipe", *map(str, (*center(start), *center(end))), "560")
            time.sleep(.6)
            self.home()
        raise Problem(LAYOUT)

    def collect(self):
        today = datetime.now(KST).date()
        days = {}
        # A WebView left open overnight can still be showing yesterday's calendar.
        try:
            self.calendar(today)
        except Problem:
            home = [n for n in self.nodes if label(n) == "홈" and n.get("clickable") == "true"]
            if len(home) != 1:
                raise
            self.tap(home[0])
            self.calendar(today)
        # List layout includes the course code and the complete side dish list.
        options = [n for n in self.nodes if label(n) == "리스트형 보기" and center(n)[0]]
        if len(options) == 1:
            self.tap(options[0])
        for offset in range(9):
            day = today + timedelta(days=offset)
            if day.weekday() >= 5 or not self.reveal(today, day):
                continue
            self.tap(self.calendar(today)[day])
            image = self.picture()
            for name in ("대표식당 멀티캠퍼스", "점심"):
                if not selected(self.button(name), image):
                    self.tap(self.button(name))
                    image = self.picture()
            # On a slow connection the date can change before the old cards disappear.
            for attempt in range(3):
                if not all(selected(n, image) for n in (self.calendar(today)[day],
                           self.button("대표식당 멀티캠퍼스"), self.button("점심"))):
                    raise Problem(LAYOUT)
                cards = parse_cards(self.buttons)
                if cards:
                    if attempt or not days or cards != next(reversed(days.values())):
                        break
                elif any(label(n) == "지금은 운영시간이 아니에요." for n in self.nodes):
                    break
                time.sleep(1)
                self.home()
                image = self.picture()
            else:
                raise Problem("점심 메뉴 또는 미운영 안내를 확인하지 못했습니다.")
            days[day.strftime("%Y%m%d")] = cards
        return days


def main(action):
    serial = connect(action != "status")
    if not serial:
        return {"running": False}
    app = Reader(serial)
    if action == "status":
        return {"running": True, "foreground": app.foreground()}
    app.open()
    app.home(6)
    app.button("대표식당 멀티캠퍼스")
    return {"running": True, "days": app.collect()}


if __name__ == "__main__":
    try:
        if sys.argv[1] == "status":
            result = main("status")
        elif sys.argv[1] == "collect":
            with (ROOT / ".local/android.lock").open("a+b") as lock:
                try:
                    msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
                except OSError:
                    raise Problem("이미 에뮬레이터에서 식단을 가져오고 있습니다.")
                result = main("collect")
        else:
            raise Problem("지원하지 않는 작업입니다.")
    except Problem as error:
        result = {"error": str(error)}
    except (OSError, subprocess.SubprocessError, ET.ParseError):
        result = {"error": "Android SDK와 LunchBot_API35 연결을 확인하세요."}
    print(json.dumps(result, ensure_ascii=False))
