"""Serve immutable originals to ONLYOFFICE viewers and disposable print sessions."""
import base64
import hashlib
import hmac
import http.client
import json
import os
import re
import secrets
import shutil
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote


MAX_SIZE = 120 * 1024 * 1024
LIFETIME = 15 * 60
CONFIG = re.compile(r"/api/print-tasks/([1-9][0-9]{0,18})/office-view")
LAYOUT = re.compile(r"/api/print-tasks/([1-9][0-9]{0,18})/office-layout")
DISCARD = re.compile(r"/discard/(shoe-layout-[1-9][0-9]{0,18}-[a-f0-9]{32})/([a-f0-9]{64})")
SOURCE = re.compile(r"/source/([1-9][0-9]{0,18})/([a-f0-9]{64})/([0-9]{10})/([a-f0-9]{64})/order\.(xlsx?)")
TYPES = {
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "xls": "application/vnd.ms-excel",
}


class ViewError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def encode(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=")


def token(secret, payload):
    header = encode(b'{"alg":"HS256","typ":"JWT"}')
    data = header + b"." + encode(json.dumps(payload, separators=(",", ":")).encode())
    return (data + b"." + encode(hmac.digest(secret, data, "sha256"))).decode()


def signature(secret, task, digest, expires, ext):
    data = f"shoe-original:{task}:{digest}:{expires}:{ext}".encode()
    return hmac.new(secret, data, "sha256").hexdigest()


def discard_signature(secret, key):
    return hmac.new(secret, f"discard:{key}".encode(), "sha256").hexdigest()


def configuration(secret, task, name, ext, digest, *, layout=False, if_match=None):
    now = int(time.time())
    expires = now + LIFETIME
    mac = signature(secret, task, digest, expires, ext)
    config = {
        "documentType": "cell",
        "document": {
            "fileType": ext,
            "title": name,
            "key": f"shoe-{task}-{digest}",
            "url": f"http://shoe-excel-files:8080/source/{task}/{digest}/{expires}/{mac}/order.{ext}",
            "permissions": {"edit": False, "comment": False, "review": False, "fillForms": False,
                            "download": False, "print": True, "copy": True},
        },
        "editorConfig": {
            "mode": "view",
            "lang": "zh-CN",
            "user": {"id": "reader-" + secrets.token_hex(10), "name": "打印中心"},
            "coEditing": {"mode": "strict", "change": False},
            "customization": {"macros": False, "plugins": False, "hideRightMenu": True,
                              "help": False, "feedback": False, "compactHeader": True},
        },
    }
    if layout:
        doc = config["document"]
        if if_match != f'"{doc["key"]}"':
            raise ViewError(412, "原文件版本已变化，请返回列表重新打开")
        # A fresh key keeps changes out of the viewer cache and every other session.
        key = f"shoe-layout-{task}-{secrets.token_hex(16)}"
        doc["key"] = key
        doc["title"] = f"临时打印副本-{task}.{ext}"
        doc["permissions"].update(edit=True, chat=False)
        editor = config["editorConfig"]
        editor["mode"] = "edit"
        editor["user"] = {"id": "layout-" + secrets.token_hex(10), "name": "临时打印"}
        editor["callbackUrl"] = f"http://shoe-excel-files:8080/discard/{key}/{discard_signature(secret, key)}"
        editor["customization"].update(forcesave=False, autosave=False, compactToolbar=True)
    config["token"] = token(secret, {**config, "iat": now, "exp": expires})
    return config


def original(task, output=None):
    # A fixed upstream and numeric task ID keep the same scope as the download button.
    # Do not follow redirects or forward caller-supplied headers, paths or URLs.
    conn = http.client.HTTPConnection("nginx", 80, timeout=35)
    try:
        conn.request("GET", f"/api/print-tasks/{task}/original")
        with conn.getresponse() as response:
            if response.status != 200:
                if response.status in (400, 403, 404, 409, 410):
                    raise ViewError(response.status, "原文件不可用，请刷新打印列表后重试")
                raise ViewError(503, "订单原件服务暂时不可用")
            disposition = response.getheader("Content-Disposition", "")
            encoded = re.search(r"filename\*=UTF-8''([^;]+)", disposition, re.I)
            name = unquote(encoded[1]) if encoded else response.headers.get_filename() or ""
            name = re.sub(r'[\\/<>\x00-\x1f]', "_", name)
            ext = name.rsplit(".", 1)[-1].lower()
            if ext not in TYPES:
                raise ViewError(415, "仅支持 .xls 和 .xlsx 订单文件")
            length = int(response.getheader("Content-Length", "0"))
            if not 0 < length <= MAX_SIZE:
                raise ViewError(413, "原文件为空或超过在线查看大小限制")
            digest = hashlib.sha256()
            size = 0
            while chunk := response.read(1024 * 128):
                size += len(chunk)
                if size > length:
                    raise ViewError(502, "原文件长度不符")
                digest.update(chunk)
                if output is not None:
                    output.write(chunk)
            if size != length:
                raise ViewError(502, "原文件读取不完整")
            return name, ext, digest.hexdigest()
    finally:
        conn.close()


class Viewer(BaseHTTPRequestHandler):
    slots = threading.BoundedSemaphore(6)

    def log_message(self, *args):
        # Never log the source URL, filename or JWT.
        pass

    def send_data(self, status, mime, length):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(length))
        self.send_header("Cache-Control", "private, no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()

    def json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode()
        self.send_data(status, "application/json; charset=utf-8", len(body))
        self.wfile.write(body)

    def source(self, task, digest, expires, mac, ext):
        expected = signature(self.server.secret, task, digest, expires, ext)
        if not hmac.compare_digest(mac, expected) or int(expires) <= time.time():
            raise ViewError(403, "文件链接无效或已过期")
        # Verify before sending any bytes. A re-upload must not populate an old key.
        with tempfile.TemporaryFile() as file:
            _, current_ext, current_hash = original(task, file)
            if current_hash != digest or current_ext != ext:
                raise ViewError(409, "原文件已经更新，请重新打开")
            self.send_data(200, TYPES[ext], file.tell())
            file.seek(0)
            shutil.copyfileobj(file, self.wfile)

    def do_POST(self):
        # Internal acknowledgement only. Never open a callback URL or store any changes.
        self.close_connection = True
        match = DISCARD.fullmatch(self.path)
        if not match or not hmac.compare_digest(match[2], discard_signature(self.server.secret, match[1])):
            return self.json(404, {"error": 1})
        length = self.headers.get("Content-Length", "0")
        if not re.fullmatch(r"[0-9]{1,7}", length) or int(length) > 1024 * 1024:
            return self.json(413, {"error": 1})
        self.connection.settimeout(10)
        self.rfile.read(int(length))
        self.json(200, {"error": 0})

    def do_GET(self):
        if self.path == "/health":
            return self.json(200, {"ready": True})
        if not self.slots.acquire(blocking=False):
            return self.json(503, {"message": "在线查看繁忙，请稍后重试"})
        try:
            config = CONFIG.fullmatch(self.path)
            layout = LAYOUT.fullmatch(self.path)
            source = SOURCE.fullmatch(self.path)
            if config or layout:
                task = (config or layout)[1]
                self.json(200, configuration(self.server.secret, task, *original(task),
                                             layout=bool(layout), if_match=self.headers.get("If-Match")))
            elif source:
                self.source(*source.groups())
            else:
                self.json(404, {"message": "无效的查看请求"})
        except ViewError as error:
            self.json(error.status, {"message": str(error)})
        except (BrokenPipeError, ConnectionResetError):
            pass
        except (OSError, ValueError, http.client.HTTPException):
            self.json(502, {"message": "无法读取原文件，请稍后重试"})
        finally:
            self.slots.release()


if __name__ == "__main__":
    with ThreadingHTTPServer(("0.0.0.0", 8080), Viewer) as server:
        server.secret = os.environ["JWT_SECRET"].encode()
        if len(server.secret) < 32:
            raise RuntimeError("A strong ONLYOFFICE JWT secret is required")
        server.serve_forever()
