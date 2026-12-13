"""Install or update the viewer locations without replacing the nginx bind-mount inode."""
import datetime
import fcntl
import os
from pathlib import Path
import subprocess
import urllib.request


CONF = Path("/home/lds/shoe-factory-nginx/default.conf")
SITE = "http://100.107.45.39"
HERE = Path(__file__).resolve().parent
BEGIN = "# BEGIN shoe-office"
END = "# END shoe-office"
API = "    location ~ ^/api(?:/|$) {"


def patch(text, block):
    if block.count(BEGIN) != 1 or block.count(END) != 1 or text.count(API) != 1:
        raise ValueError("Unexpected proxy configuration")
    if BEGIN in text or END in text:
        if text.count(BEGIN) != 1 or text.count(END) != 1:
            raise ValueError("Unexpected office markers")
        a, b = text.index(BEGIN), text.index(END) + len(END)
        if not a < b < text.index(API):
            raise ValueError("Office locations must precede API regex")
        text = text[:a] + text[b:].lstrip("\n")
    return text.replace(API, block.strip() + "\n\n" + API)


def reload_nginx():
    for args in (["-t"], ["-s", "reload"]):
        subprocess.run(["docker", "exec", "nginx", "nginx", *args], check=True)


def main():
    os.umask(0o077)
    with CONF.open("r+b") as handle:
        fcntl.flock(handle, fcntl.LOCK_EX)
        old = handle.read()
        new = patch(old.decode(), (HERE / "nginx.conf").read_text()).encode()
        if new == old:
            return
        stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S-%f")
        backup = HERE / f"nginx-{stamp}.bak"
        backup.write_bytes(old)
        print("Backup:", backup)

        def apply(contents):
            handle.seek(0)
            handle.write(contents)
            handle.truncate()
            handle.flush()
            os.fsync(handle.fileno())
            reload_nginx()

        try:
            apply(new)
            # Check a fresh connection after old workers start draining.
            import time
            time.sleep(1)
            for path in ("/api/customer-configs", "/mobile/", "/onlyoffice/web-apps/apps/api/documents/api.js"):
                with urllib.request.urlopen(SITE + path, timeout=12) as response:
                    prefix = response.read(256)
                    if response.status != 200 or not prefix:
                        raise RuntimeError("Route check failed: " + path)
                    if path.endswith(".js") and b"<!doctype" in prefix.lower():
                        raise RuntimeError("Unexpected SPA fallback")
        except BaseException:
            apply(old)
            raise


if __name__ == "__main__":
    main()
