from copy import deepcopy
from io import BytesIO
from unittest import TestCase

from fastapi.testclient import TestClient
from PIL import Image
from shoe_factory_data.main import app


class SizeSummaryTest(TestCase):
    def setUp(self):
        self.client = self.enterContext(TestClient(app))
        self.payload = {
            "developmentNo": "JCD-195-24-01", "generatedAt": "2026-11-22T12:00:00+08:00",
            "customerStyleNos": ["AGENT-WV"], "colors": ["BEIGE COMBO"], "detailCount": 2, "orderCount": 1,
            "columns": [
                {"key": "6.5", "label": "6.5", "doubleLabel": "36"},
                {"key": "7", "label": "7", "doubleLabel": "37"},
            ],
            "rows": [{"orderNo": "A", "customerName": "客户甲", "sizeType": "单码", "sizeQuantities": {"6.5": 2, "7": 3}, "quantity": 5}],
            "totals": {"6.5": 2, "7": 3}, "totalQuantity": 5,
        }
    def test_returns_a_png_with_the_blue_header_orange_comparison_and_total_row(self):
        response = self.client.post("/reports/size-summary/render", json=self.payload)
        self.assertEqual(response.status_code, 200, response.text if response.status_code != 200 else "")
        self.assertEqual(response.headers["content-type"], "image/png")
        with Image.open(BytesIO(response.content)) as image:
            colors = {color for _, color in image.getcolors(image.width * image.height)}
            self.assertIn((31, 78, 120), colors)
            self.assertIn((198, 89, 17), colors)
            self.assertIn((221, 235, 247), colors)
            self.assertEqual(image.getpixel((2, 2)), (31, 78, 120))
            self.assertEqual(image.getpixel((2, image.height - 3)), (221, 235, 247))
    def test_rejects_inconsistent_row_and_column_totals(self):
        for kind in ("row", "column", "total", "unknown"):
            payload = deepcopy(self.payload)
            if kind == "row": payload["rows"][0]["quantity"] = 6
            elif kind == "column": payload["totals"]["7"] = 4
            elif kind == "total": payload["totalQuantity"] = 6
            else: payload["rows"][0]["sizeQuantities"] = {"unmapped": 5}
            self.assertEqual(self.client.post("/reports/size-summary/render", json=payload).status_code, 422)
    def test_rejects_oversized_images_before_allocating_them(self):
        payload = deepcopy(self.payload)
        payload["rows"] *= 140
        payload["totals"] = {"6.5": 280, "7": 420}
        payload["totalQuantity"] = 700
        self.assertEqual(self.client.post("/reports/size-summary/render", json=payload).status_code, 422)
