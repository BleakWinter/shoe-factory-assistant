from copy import deepcopy
from io import BytesIO
from unittest import TestCase
from unittest.mock import patch

from fastapi.testclient import TestClient
from PIL import Image, ImageDraw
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
    def test_draws_material_headers_and_values_with_multiline_row_height(self):
        payload = deepcopy(self.payload)
        payload["visibleColumns"] = ["orderNo", "developmentNo", "upperMaterial", "liningMaterial", "sizeType", "size:6.5", "size:7", "quantity"]
        payload["rows"][0].update({"upperMaterial": "羊皮\n绒面羊皮\n拼色羊皮", "liningMaterial": "猪皮里\n羊皮垫脚"})
        texts = []
        draw_text = ImageDraw.ImageDraw.text
        def capture(draw, xy, text, *args, **kwargs):
            texts.append(text)
            return draw_text(draw, xy, text, *args, **kwargs)
        with patch.object(ImageDraw.ImageDraw, "text", capture):
            response = self.client.post("/reports/size-summary/render", json=payload)
        self.assertEqual(response.status_code, 200, response.text if response.status_code != 200 else "")
        for value in ("面料", "里料/垫脚", "羊皮", "绒面羊皮", "拼色羊皮", "猪皮里", "羊皮垫脚"):
            self.assertIn(value, texts)
        baseline = self.client.post("/reports/size-summary/render", json=self.payload)
        with Image.open(BytesIO(response.content)) as image, Image.open(BytesIO(baseline.content)) as empty:
            self.assertGreater(image.height, empty.height)
    def test_wraps_long_materials_without_losing_text_and_rejects_excessive_height(self):
        payload = deepcopy(self.payload)
        payload["visibleColumns"] = ["orderNo", "developmentNo", "upperMaterial", "liningMaterial", "sizeType", "size:6.5", "size:7", "quantity"]
        material = "拼色绒面羊皮和金属光泽牛皮" * 8
        payload["rows"][0].update({"upperMaterial": material, "liningMaterial": None})
        texts = []
        draw_text = ImageDraw.ImageDraw.text
        def capture(draw, xy, text, *args, **kwargs):
            if 490 < xy[0] < 790 and xy[1] > 76:
                texts.append(text)
            return draw_text(draw, xy, text, *args, **kwargs)
        with patch.object(ImageDraw.ImageDraw, "text", capture):
            response = self.client.post("/reports/size-summary/render", json=payload)
        self.assertEqual(response.status_code, 200, response.text if response.status_code != 200 else "")
        self.assertGreater(len(texts), 1)
        self.assertEqual("".join(texts), material)
        payload["rows"][0]["upperMaterial"] = "羊皮\n" * 300
        self.assertEqual(self.client.post("/reports/size-summary/render", json=payload).status_code, 422)
    def test_renders_only_selected_columns_and_keeps_the_full_total(self):
        payload = deepcopy(self.payload)
        payload["visibleColumns"] = ["orderNo", "outsole", "sizeType", "size:6.5", "quantity", "shipmentStatus"]
        payload["rows"][0].update({"upperMaterial": "羊皮\n" * 300, "liningMaterial": "猪皮里", "outsole": "橡胶底\n木包跟"})
        texts = []
        draw_text = ImageDraw.ImageDraw.text
        def capture(draw, xy, text, *args, **kwargs):
            texts.append(text)
            return draw_text(draw, xy, text, *args, **kwargs)
        with patch.object(ImageDraw.ImageDraw, "text", capture):
            response = self.client.post("/reports/size-summary/render", json=payload)
        self.assertEqual(response.status_code, 200, response.text if response.status_code != 200 else "")
        for value in ("大底", "橡胶底", "木包跟", "6.5", "未出货", "5"):
            self.assertIn(value, texts)
        for value in ("面料", "里料/垫脚", "猪皮里", "羊皮", "7", "37", "3", "JCD-195-24-01"):
            self.assertNotIn(value, texts)
        self.assertLess(texts.index("大底"), texts.index("单/双码"))
    def test_hides_all_materials_by_default_and_can_render_without_any_size_columns(self):
        payload = deepcopy(self.payload)
        payload["rows"][0].update({"upperMaterial": "羊皮\n" * 300, "liningMaterial": "猪皮里", "outsole": "橡胶底"})
        self.assertEqual(self.client.post("/reports/size-summary/render", json=payload).status_code, 200)
        payload["visibleColumns"] = ["orderNo", "sizeType", "quantity"]
        self.assertEqual(self.client.post("/reports/size-summary/render", json=payload).status_code, 200)
    def test_rejects_unknown_duplicate_or_missing_required_visible_columns(self):
        for columns in (["orderNo", "sizeType", "quantity", "unknown"],
                        ["orderNo", "sizeType", "quantity", "outsole", "outsole"],
                        ["orderNo"], ["orderNo", "sizeType", "quantity", "size:unknown"]):
            payload = deepcopy(self.payload)
            payload["visibleColumns"] = columns
            self.assertEqual(self.client.post("/reports/size-summary/render", json=payload).status_code, 422)
    def test_rejects_oversized_images_before_allocating_them(self):
        payload = deepcopy(self.payload)
        payload["rows"] *= 140
        payload["totals"] = {"6.5": 280, "7": 420}
        payload["totalQuantity"] = 700
        self.assertEqual(self.client.post("/reports/size-summary/render", json=payload).status_code, 422)
