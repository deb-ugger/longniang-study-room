"""Windows foreground sampler and local Time Tracker companion."""
import ctypes
import json
import re
import secrets
import sqlite3
import threading
import time
from ctypes import wintypes
from datetime import date, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import psutil
from control import api, init_token

ROOT = Path(__file__).resolve().parent
DIST = ROOT / "dist_prod"
DATA = ROOT / "dist_study_data"
BROWSERS = {"msedge.exe": "Edge", "chrome.exe": "Chrome"}
TECH = re.compile(r"交换机|网络协议|计算机网络|路由器|编程|数据结构|算法|课程|教程|网课|面试|C\+\+|Linux|VLAN|Wireshark|tcpdump|LoopGuard|Ethernet|ARP/ND|Socket|epoll|CMake", re.I)
VIDEO = ("bilibili.com", "douyin.com", "youtube.com", "kuaishou.com", "ixigua.com", "youku.com", "tiktok.com", "xiaohongshu.com")
LEARN = ("github.com", "leetcode.cn", "leetcode.com", "cppreference.com", "kernel.org", "csdn.net", "rfc-editor.org", "stackoverflow.com", "zhipin.com", "牛客.com", "nowcoder.com")
APPS = {"code.exe", "cursor.exe", "devenv.exe", "clion64.exe", "wireshark.exe"}
PLAY = {"bilibili.exe", "douyin.exe", "steam.exe", "league of legends.exe", "wegame.exe"}
user32 = ctypes.windll.user32
user32.GetForegroundWindow.restype = wintypes.HWND
user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]


class LastInput(ctypes.Structure):
    _fields_ = [("size", wintypes.UINT), ("tick", wintypes.DWORD)]


def foreground(exclude_pid=None):
    pid = wintypes.DWORD()
    hwnd = user32.GetForegroundWindow()
    if not hwnd or not user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid)):
        return ""
    if pid.value == exclude_pid:
        return ""
    try:
        return psutil.Process(pid.value).name().lower()
    except psutil.Error:
        return ""


def idle_seconds():
    info = LastInput()
    info.size = ctypes.sizeof(info)
    if not user32.GetLastInputInfo(ctypes.byref(info)):
        return 0
    return ((ctypes.windll.kernel32.GetTickCount() - info.tick) & 0xffffffff) / 1000


KINDS = ("学习", "娱乐", "其他")


def site_key(host):
    key = host.lower().rstrip(".").removeprefix("www.")
    if key.endswith(".bilibili.com"):
        return "bilibili.com"
    return key


def category(host, title):
    def matches(domains):
        return any(host == d or host.endswith("." + d) for d in domains)
    if host in APPS or matches(LEARN) or TECH.search(title):
        return "学习"
    if host in PLAY or matches(VIDEO):
        return "娱乐"
    return "其他"


def pairing_key():
    if not (DIST / "manifest.json").exists():
        raise RuntimeError("请先在 time-tracker 目录运行 npm run build")
    DATA.mkdir(exist_ok=True)
    from longniang import install_clips
    install_clips()
    key_file = DATA / "pairing.txt"
    if not key_file.exists():
        key_file.write_text(secrets.token_hex(32), encoding="ascii")
    key = key_file.read_text(encoding="ascii").strip()
    if not re.fullmatch("[a-f0-9]{64}", key):
        raise RuntimeError("本地配对文件格式错误")
    target = DIST / "study-key.txt"
    if not target.exists() or target.read_text(encoding="ascii") != key:
        target.write_text(key, encoding="ascii")
    return key


class ActivityHandler(BaseHTTPRequestHandler):
    def authorized(self):
        return self.headers.get("Host") == "127.0.0.1:17849" and secrets.compare_digest(
            self.headers.get("X-Study-Key", "").encode(), self.server.key.encode())

    def do_GET(self):
        if self.path.startswith("/api/"):
            return api(self,self.path[5:],False)
        if self.path != "/state" or not self.authorized():
            return self.send_error(403)
        data = json.dumps(dict(web=self.server.web, enabled=self.server.enabled, mood=self.server.mood,
                               browserOptions=self.server.browser_options, size=self.server.size,
                               focus=self.server.focus, displays=getattr(self.server,"displays",[]),
                               events=[e for e in self.server.pet_events if time.time()-e["at"]<6],
                               remind=time.monotonic() < self.server.remind_until)).encode()
        self.send_response(200)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *args):
        pass

    def do_POST(self):
        if self.path.startswith("/api/") or self.path == "/pet":
            return api(self,self.path[5:],True)
        if self.path != "/activity" or not self.authorized():
            return self.send_error(403)
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 4096:
                return self.send_error(400)
            data = json.loads(self.rfile.read(size))
            browser, host, title = data["browser"], data["host"], data["title"]
            if (browser not in BROWSERS.values() or not isinstance(host, str)
                    or (host and not re.fullmatch(r"[\w.:\[\]-]{1,255}", host))
                    or not isinstance(title, str) or len(title) > 120):
                return self.send_error(400)
            media = {entry["host"] for entry in data.get("media", [])
                     if re.fullmatch(r"[\w.:\[\]-]{1,255}", entry["host"])}
        except (KeyError, ValueError, TypeError):
            return self.send_error(400)
        if self.server.enabled:
            if data.get("version") == 2:
                self.server.modern.add(browser)
            self.server.latest[browser] = (time.monotonic(), host, " ".join(title.split()))
            self.server.media[browser] = media
        self.send_response(204)
        self.end_headers()


class LocalServer(ThreadingHTTPServer):
    def __init__(self, key):
        self.key = key
        self.control_key = init_token()
        self.commands = None
        self.focus = {"phase":"idle"}
        self.size = 180
        self.browser_options = dict.fromkeys(BROWSERS.values(),True)
        self.pet_events = []
        self.latest = {}
        self.media = {}
        self.modern = set()
        self.enabled = False
        self.web = True
        self.mood = "rest"
        self.remind_until = 0
        super().__init__(("127.0.0.1", 17849), ActivityHandler)
        self.socket.settimeout(1)
        threading.Thread(target=self.serve_forever, daemon=True).start()

    def get_request(self):
        stream, addr = super().get_request()
        stream.settimeout(2)
        return stream, addr


class Monitor:
    def __init__(self, server, path):
        self.server = server
        self.db = sqlite3.connect(path)
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS usage (
                day TEXT, source TEXT, host TEXT, title TEXT, kind TEXT, seconds REAL,
                PRIMARY KEY(day, source, host, title));
            CREATE TABLE IF NOT EXISTS site_rules (host TEXT PRIMARY KEY,kind TEXT);
            CREATE TABLE IF NOT EXISTS playback (
                day TEXT, source TEXT, host TEXT, seconds REAL, PRIMARY KEY(day,source,host));
            CREATE TABLE IF NOT EXISTS labels (
                host TEXT, title TEXT, kind TEXT, PRIMARY KEY(host, title));
        """)
        self.playing = set()
        self.rules = dict(self.db.execute("SELECT host,kind FROM site_rules"))
        self.labels = {(h, t): k for h, t, k in self.db.execute("SELECT * FROM labels")}
        self.current = None
        self.streak = 0
        self.last_play = 0
        self.next_alert = 120
        self.last_tick = time.monotonic()

    def enable(self, active):
        self.server.enabled = active
        self.server.remind_until = 0
        self.server.latest.clear()
        self.server.media.clear()
        self.playing.clear()
        self.current = None
        self.streak = 0
        self.next_alert = 120
        self.last_tick = time.monotonic()

    def sample(self, now, process, idle):
        elapsed = now - self.last_tick
        self.last_tick = now
        self.current = None
        if now - self.last_play > 30:
            self.streak = 0
            self.next_alert = 120
        if not self.server.enabled or not 0 < elapsed < 3:
            return False
        # Visible media on another monitor is tracked separately from foreground time.
        self.playing.clear()
        if process in ("lockapp.exe", "logonui.exe"):
            return False
        with self.db:
            for browser, (stamp, _, _) in list(self.server.latest.items()):
                if now-stamp > 3.5:
                    continue
                for host in sorted(self.server.media.get(browser, ())):
                    key = site_key(host)
                    self.playing.add(key)
                    self.db.execute("""INSERT INTO playback VALUES(?,?,?,?)
                        ON CONFLICT(day,source,host) DO UPDATE SET seconds=seconds+excluded.seconds""",
                        (date.today().isoformat(), browser, host, elapsed))
        if process in BROWSERS:
            source = BROWSERS[process]
            stamp, host, title = self.server.latest.get(source, (-10, "", ""))
            if now - stamp > 3.5 or not host:
                return False
        else:
            if not process or idle > 180 or process in ("pythonw.exe", "python.exe", "lockapp.exe", "logonui.exe"):
                return False
            source, host, title = "应用", process, ""
        kind = self.labels.get((host, title), category(host, title))
        effective_kind = self.rules.get(site_key(host), kind)
        self.current = (source, host, title, kind)
        with self.db:
            self.db.execute("""
                INSERT INTO usage VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(day, source, host, title) DO UPDATE SET
                    seconds=seconds+excluded.seconds, kind=excluded.kind
            """, (date.today().isoformat(), *self.current, elapsed))
        self.current = (source, host, title, effective_kind)
        if effective_kind == "娱乐":
            self.streak += elapsed
            self.last_play = now
            if self.streak >= self.next_alert:
                self.next_alert += 180
                return True
        return False

    def summary(self, days=1):
        today = date.today()
        dates = [(today-timedelta(days=i)).isoformat() for i in reversed(range(7))]
        history = {day: [0., 0., 0.] for day in dates}
        sites = {}
        def group(source, host):
            key = site_key(host)
            item = sites.setdefault((source,key), dict(source=source,host=key,times=[0.,0.,0.],media=0.,domains={}))
            detail = item["domains"].setdefault(host, dict(total=0.,media=0.))
            return item,detail
        for day, source, host, kind, seconds in self.db.execute("""
                SELECT day,source,host,kind,sum(seconds) FROM usage
                WHERE day BETWEEN ? AND ? GROUP BY day,source,host,kind""", (dates[0],dates[-1])):
            index = KINDS.index(self.rules.get(site_key(host), kind))
            history[day][index] += seconds
            if day >= dates[-days]:
                item, detail = group(source, host)
                item["times"][index] += seconds
                detail["total"] += seconds
        for source,host,seconds in self.db.execute("""
                SELECT source,host,sum(seconds) FROM playback
                WHERE day BETWEEN ? AND ? GROUP BY source,host""", (dates[-days],dates[-1])):
            item, detail = group(source,host)
            item["media"] += seconds
            detail["media"] += seconds
        for (source,key),item in sites.items():
            item["sources"] = [source]
            item["override"] = self.rules.get(key)
            item["total"] = sum(item["times"])
        rows = sorted(sites.values(), key=lambda item: (-item["total"], -item["media"], item["host"]))
        now = time.monotonic()
        browsers = {}
        for browser in BROWSERS.values():
            stamp, host, _ = self.server.latest.get(browser, (-100., "", ""))
            browsers[browser] = "离线" if now-stamp > 5 else "已连接" if browser in self.server.modern else "请重载"
        return dict(rows=rows, history=history, days=days, browsers=browsers,
                    current=site_key(self.current[1]) if self.current else "",
                    enabled=self.server.enabled, web=self.server.web,
                    playing=sorted(self.playing))

    def classify_site(self, host, kind):
        key = site_key(host)
        if kind not in (*KINDS, "自动") or not key:
            return
        with self.db:
            if kind == "自动":
                self.db.execute("DELETE FROM site_rules WHERE host=?", (key,))
                self.rules.pop(key, None)
            else:
                self.db.execute("INSERT OR REPLACE INTO site_rules VALUES(?,?)", (key,kind))
                self.rules[key] = kind
        self.streak = 0
        self.next_alert = 120

    def relabel(self, host, title, kind):
        self.labels[host, title] = kind
        with self.db:
            self.db.execute("INSERT OR REPLACE INTO labels VALUES(?,?,?)", (host, title, kind))
            self.db.execute("UPDATE usage SET kind=? WHERE host=? AND title=?", (kind, host, title))
        self.streak = 0
        self.next_alert = 120

    def rows(self, day=None):
        return self.db.execute("""
            SELECT source,host,title,kind,seconds FROM usage
            WHERE day=? ORDER BY seconds DESC
        """, (day or date.today().isoformat(),)).fetchall()


def duration(seconds):
    minutes, seconds = divmod(int(seconds), 60)
    return f"{minutes // 60:02}:{minutes % 60:02}:{seconds:02}"


def report(day):
    path = DATA / "study.db"
    if not path.exists():
        print("暂无监督记录")
        return
    with sqlite3.connect(path.as_uri() + "?mode=ro", uri=True) as db:
        rows = db.execute("""SELECT source,host,kind,sum(seconds) FROM usage
                             WHERE day=? GROUP BY source,host,kind ORDER BY 4 DESC""", (day,))
        for source, host, kind, seconds in rows:
            print(duration(seconds), kind, source, host)


if __name__ == "__main__":
    import sys
    if "--report" in sys.argv:
        report(sys.argv[2] if len(sys.argv) > 2 else date.today().isoformat())
    else:
        sys.modules["study"] = sys.modules[__name__]
        from window import run
        run()
