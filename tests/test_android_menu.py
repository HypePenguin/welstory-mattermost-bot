"""Run from the project root with .local/ocr/Scripts/python.exe -m unittest discover -s tests."""
import unittest
from unittest.mock import Mock, patch
from datetime import date
from xml.etree.ElementTree import Element
from PIL import Image
from scripts.android_menu import parse_cards, Problem, Reader, selected, meal_jpeg, photo_region
from scripts.android_menu import internet_ready, PACKAGE, NETWORK, APP_NETWORK


READY = ("Active default network: 100\n"
         "  NetworkAgentInfo{network{100} ni{WIFI CONNECTED extra: } "
         "Score(Policies : EVER_VALIDATED&IS_VALIDATED ; KeepConnected : 0)}")


def button(text):
    return Element("node", {"text": text, "bounds": "[10,10][100,100]"})


class AndroidMenuTest(unittest.TestCase):
    def test_only_active_validated_connection_counts(self):
        self.assertTrue(internet_ready(READY))
        self.assertFalse(internet_ready("Active default network: none"))
        self.assertFalse(internet_ready(READY.replace("network: 100", "network: 101")))
        self.assertFalse(internet_ready(READY.replace("&IS_VALIDATED", "")))
        self.assertFalse(internet_ready(READY.replace("CONNECTED", "DISCONNECTED")))

    @patch("scripts.android_menu.time.sleep")
    def test_startup_waits_through_unstable_network(self, sleep):
        reader = Reader("test")
        reader.run = Mock(side_effect=["", READY, "", READY, READY])
        reader.wait_for_internet()
        self.assertEqual(reader.run.call_count, 5)
        self.assertEqual(sleep.call_count, 4)

    @patch("scripts.android_menu.time.sleep")
    @patch("scripts.android_menu.time.monotonic", side_effect=[0, 1, 47])
    def test_network_timeout_never_launches_app(self, clock, sleep):
        reader = Reader("test")
        reader.run = Mock(side_effect=["package:installed", "", "Active default network: none"])
        with self.assertRaisesRegex(Problem, NETWORK):
            reader.open()
        self.assertEqual(reader.run.call_count, 3)

    def test_network_dialog_does_not_report_login_error(self):
        reader = Reader("test")
        reader.foreground = Mock(return_value=True)
        reader.run = Mock(return_value=f'<hierarchy><node package="{PACKAGE}" text="네트워크 연결상태를 확인해주세요" /></hierarchy>')
        with self.assertRaisesRegex(Problem, APP_NETWORK):
            reader.home()

    def test_detail_requires_matching_title_and_course(self):
        nodes = [button("메뉴 상세"), Element("node", {"class": "android.widget.TextView", "text": "A:한식"}),
                 Element("node", {"class": "android.widget.TextView", "text": "우동"}),
                 Element("node", {"class": "android.widget.Image", "text": "우동", "bounds": "[107,304][976,1049]"})]
        self.assertEqual(photo_region(nodes, "우동", "A:한식"), (107, 304, 976, 1049))
        self.assertIsNone(photo_region(nodes, "우동", "B:일품"))
        self.assertIsNone(photo_region(nodes, "떡국", "A:한식"))
        self.assertIsNone(photo_region(nodes + [nodes[-1]], "우동", "A:한식"))

    def test_never_publish_full_screen_or_empty_photo(self):
        screen = Image.new("RGB", (1080, 2400), "white")
        self.assertIsNone(meal_jpeg(screen, (107, 304, 976, 1049)))
        screen.paste("#cc6222", (300, 490, 780, 830))
        self.assertIsNone(meal_jpeg(screen, (0, 0, 1080, 2400)))
        for region in [(107, 304, 976, 1049), (212, 458, 868, 894)]:
            self.assertTrue(meal_jpeg(screen, region).startswith("/9j/"))

    def test_courses(self):
        cards = parse_cards([
            button("메뉴"), button("오늘 1.1"),
            button("우동 즐겨찾기에 추가 B:일품 990kcal 우동 우동,김밥,단무지"),
            button("참치찌개&전 즐겨찾기에 추가 A:한식 1,011kcal 참치찌개&전 참치찌개,밥,전,케찹&계란"),
        ])
        self.assertEqual([m["courseType"] for m in cards], ["BB", "CC"])
        self.assertEqual(cards[0]["name"], "참치찌개")
        self.assertEqual(cards[0]["components"][-1]["name"], "케찹&계란")

    def test_incomplete_course(self):
        for value in ["우동 즐겨찾기에 추가 B:일품 990kcal 우동 우동,김밥…",
                      "A:한식 1,200kcal", "메뉴 즐겨찾기에 추가 C:기타"]:
            with self.assertRaises(Problem):
                parse_cards([button(value)])

    def test_calendar_requires_local_today_and_matching_weekdays(self):
        reader = Reader("test")
        reader.buttons = [button(t) for t in ("목 31", "오늘 1.1", "토 2", "일 3", "월 4")]
        days = reader.calendar(date(2027, 1, 1))
        self.assertIn(date(2026, 12, 31), days)
        self.assertIn(date(2027, 1, 4), days)
        with self.assertRaises(Problem):
            reader.calendar(date(2027, 1, 2))
        reader.buttons[-1] = button("화 5")
        with self.assertRaises(Problem):
            reader.calendar(date(2027, 1, 1))

    def test_require_active_chip(self):
        chip = button("점심")
        self.assertFalse(selected(chip, Image.new("RGB", (150, 150), "#f8f8f8")))
        self.assertTrue(selected(chip, Image.new("RGB", (150, 150), "#ebebeb")))
