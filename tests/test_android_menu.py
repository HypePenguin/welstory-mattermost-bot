"""Run from the project root with .local/ocr/Scripts/python.exe -m unittest discover -s tests."""
import unittest
from datetime import date
from xml.etree.ElementTree import Element
from PIL import Image
from scripts.android_menu import parse_cards, Problem, Reader, selected


def button(text):
    return Element("node", {"text": text, "bounds": "[10,10][100,100]"})


class AndroidMenuTest(unittest.TestCase):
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
