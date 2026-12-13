import base64
import hashlib
import hmac
import io
import json
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch
from urllib.parse import urlsplit

import gateway
import install_proxy


class GatewayTests(unittest.TestCase):
    def setUp(self):
        self.secret = b"unit-test-only" * 4
        self.original = b"version-1"
        self.digest = hashlib.sha256(self.original).hexdigest()
        self.config = gateway.configuration(self.secret, "19", "原件.xlsx", "xlsx", self.digest)
        self.doc = self.config["document"]
        self.fields = gateway.SOURCE.fullmatch(urlsplit(self.doc["url"]).path).groups()
        self.handler = Mock(server=SimpleNamespace(secret=self.secret), wfile=io.BytesIO())

    def test_signed_payload_limits_viewer(self):
        encoded = self.config.pop("token")
        header, body, sig = encoded.split(".")
        mac = hmac.digest(self.secret, f"{header}.{body}".encode(), "sha256")
        self.assertEqual(base64.urlsafe_b64encode(mac).decode().rstrip("="), sig)
        claims = json.loads(base64.urlsafe_b64decode(body + "=="))
        self.assertEqual(claims.pop("exp") - claims.pop("iat"), 900)
        self.assertEqual(claims, self.config)
        self.assertEqual("view", claims["editorConfig"]["mode"])
        self.assertNotIn("callbackUrl", claims["editorConfig"])
        self.assertFalse(self.doc["permissions"]["edit"])
        self.assertTrue(self.doc["permissions"]["print"])
        self.assertEqual("shoe-excel-files", urlsplit(self.doc["url"]).hostname)
        self.assertNotIn("原件", self.doc["url"])

    def layout(self, if_match):
        return gateway.configuration(self.secret, "19", "原件.xlsx", "xlsx", self.digest,
                                     layout=True, if_match=if_match)

    def test_layout_is_disposable_and_bound_to_the_viewed_version(self):
        for wrong in (None, "*", '"shoe-19-old"', f'"shoe-20-{self.digest}"'):
            with self.assertRaises(gateway.ViewError) as err:
                self.layout(wrong)
            self.assertEqual(412, err.exception.status)
        source = f'"{self.doc["key"]}"'
        a, b = self.layout(source), self.layout(source)
        self.assertNotEqual(a["document"]["key"], b["document"]["key"])
        self.assertNotEqual(a["document"]["key"], self.doc["key"])
        self.assertNotEqual(a["editorConfig"]["callbackUrl"], b["editorConfig"]["callbackUrl"])
        self.assertEqual("edit", a["editorConfig"]["mode"])
        self.assertTrue(a["document"]["permissions"]["edit"])
        self.assertTrue(a["document"]["permissions"]["print"])
        self.assertFalse(a["document"]["permissions"]["download"])
        self.assertFalse(a["editorConfig"]["customization"]["macros"])
        self.assertFalse(a["editorConfig"]["customization"]["plugins"])
        self.assertEqual(self.fields[:2], gateway.SOURCE.fullmatch(urlsplit(a["document"]["url"]).path).groups()[:2])
        header, body, signature = a.pop("token").split(".")
        mac = hmac.digest(self.secret, f"{header}.{body}".encode(), "sha256")
        self.assertEqual(base64.urlsafe_b64encode(mac).decode().rstrip("="), signature)
        payload = json.loads(base64.urlsafe_b64decode(body + "=="))
        self.assertEqual(payload["document"], a["document"])
        self.assertEqual(payload["editorConfig"], a["editorConfig"])

    @patch("gateway.http.client.HTTPConnection")
    def test_layout_callback_never_downloads_or_writes_changes(self, conn):
        layout = self.layout(f'"{self.doc["key"]}"')
        callback = urlsplit(layout["editorConfig"]["callbackUrl"])
        self.assertEqual(callback.hostname, "shoe-excel-files")
        self.assertEqual(gateway.DISCARD.fullmatch(callback.path)[1], layout["document"]["key"])
        body = b'{"status":2,"url":"http://example.invalid/edited.xlsx"}'
        self.handler.headers = {"Content-Length": str(len(body))}
        self.handler.rfile = io.BytesIO(body)
        self.handler.path = callback.path
        gateway.Viewer.do_POST(self.handler)
        self.handler.json.assert_called_once_with(200, {"error": 0})
        for path in (callback.path.replace("layout-19-", "layout-20-"), "/api/print-tasks/19/office-view",
                     urlsplit(self.doc["url"]).path):
            self.handler.path = path
            gateway.Viewer.do_POST(self.handler)
            self.handler.json.assert_called_with(404, {"error": 1})
        conn.assert_not_called()

    @patch("gateway.original")
    def test_path_tampering_and_expiry_never_fetch(self, original):
        for i, value in enumerate(("21", "f" * 64, "2999999999", "e" * 64, "xls")):
            fields = list(self.fields)
            fields[i] = value
            with self.assertRaises(gateway.ViewError) as error:
                gateway.Viewer.source(self.handler, *fields)
            self.assertEqual(403, error.exception.status)
        with patch("gateway.time.time", return_value=int(self.fields[2])):
            with self.assertRaises(gateway.ViewError) as error:
                gateway.Viewer.source(self.handler, *self.fields)
            self.assertEqual(error.exception.status, 403)
        original.assert_not_called()

    def test_version_and_order_bound_to_key(self):
        for task, digest in (("19", "d" * 64), ("20", self.digest)):
            new = gateway.configuration(self.secret, task, "原件.xlsx", "xlsx", digest)
            self.assertNotEqual(self.doc["key"], new["document"]["key"])
        with patch("gateway.original", return_value=("原件.xlsx", "xlsx", "e" * 64)):
            with self.assertRaises(gateway.ViewError) as error:
                gateway.Viewer.source(self.handler, *self.fields)
        self.assertEqual(error.exception.status, 409)
        self.handler.send_data.assert_not_called()

    def test_exact_original_and_unicode(self):
        with patch("gateway.http.client.HTTPConnection") as conn:
            response = conn.return_value.getresponse.return_value.__enter__.return_value
            response.status = 200
            response.getheader.side_effect = lambda name, _: {
                "Content-Disposition": "attachment; filename*=UTF-8''%E9%9E%8B.xls",
                "Content-Length": str(len(self.original)),
            }[name]
            response.read.side_effect = [self.original, b""]
            self.assertEqual(gateway.original("19"), ("鞋.xls", "xls", self.digest))
            conn.return_value.request.assert_called_once_with("GET", "/api/print-tasks/19/original")

        def fetch(task, output):
            output.write(self.original)
            return "原件.xlsx", "xlsx", self.digest

        with patch("gateway.original", side_effect=fetch):
            gateway.Viewer.source(self.handler, *self.fields)
        self.assertEqual(self.handler.wfile.getvalue(), self.original)

    def test_only_numeric_task_path(self):
        for suffix in ["-1", "1/../2", "0", "https://example.com", "1?url=2", "01"]:
            self.assertIsNone(gateway.CONFIG.fullmatch(f"/api/print-tasks/{suffix}/office-view"))

    def test_proxy_update_is_idempotent(self):
        conf = "server {\n" + install_proxy.API + "\n    }\n}\n"
        snippet = (install_proxy.HERE / "nginx.conf").read_text()
        once = install_proxy.patch(conf, snippet)
        self.assertEqual(once, install_proxy.patch(once, snippet))
        self.assertLess(once.index(install_proxy.BEGIN), once.index(install_proxy.API))
        self.assertRaises(ValueError, install_proxy.patch, conf + conf, snippet)


if __name__ == "__main__":
    unittest.main()
