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
