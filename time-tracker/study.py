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
from review import DEFAULTS, Journal, classify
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
        data = json.dumps(dict(web=self.server.web, petHidden=self.server.pet_hidden,
                               intervention=self.server.intervention,allowUntil=self.server.allow_until, enabled=self.server.enabled, mood=self.server.mood,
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
            if not 0 < size <= 32768:
                return self.send_error(400)
            data = json.loads(self.rfile.read(size))
            browser, host, title = data["browser"], data["host"], data["title"]
            if (browser not in BROWSERS.values() or not isinstance(host, str)
                    or (host and not re.fullmatch(r"[\w.:\[\]-]{1,255}", host))
                    or not isinstance(title, str) or len(title) > 120):
                return self.send_error(400)
            path = data.get("path","")
            if not isinstance(path,str) or len(path)>512:
                return self.send_error(400)
            path=path.partition("?")[0].partition("#")[0]
            # Keep the stored text safe even if a title ended mid-surrogate.
            title=title.encode("utf8","replace").decode("utf8")
            media = {entry["host"] for entry in data.get("media", [])
                     if re.fullmatch(r"[\w.:\[\]-]{1,255}", entry["host"])}
        except (KeyError, ValueError, TypeError, AttributeError):
            return self.send_error(400)
        version = data.get("version")
        if version==3:
            self.server.modern.add(browser)
        else:
            self.server.modern.discard(browser)
        # One immutable snapshot per browser. Never pair a new page with old media.
        if self.server.enabled:
            self.server.latest[browser] = (time.monotonic(), host, " ".join(title.split()),
                                           media, path, bool(data.get("excluded")))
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
        self.intervention = []
        self.allow_until = 0
        self.pet_hidden = False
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
        self.db.execute("""CREATE TABLE IF NOT EXISTS overlap(
            day TEXT, source TEXT, host TEXT, seconds REAL, PRIMARY KEY(day,source,host))""")
        self.journal=Journal(self.db)
        self.options=dict(DEFAULTS)
        self.last_flush=time.monotonic()
        self.playing = set()
        self.rules = dict(self.db.execute("SELECT host,kind FROM site_rules"))
        self.labels = {(h, t): k for h, t, k in self.db.execute("SELECT * FROM labels")}
        self.current = None
        self.streak = 0
        self.last_play = 0
        self.next_alert = 30
        self.last_tick = time.monotonic()

    def enable(self, active):
        self.server.enabled = active
        self.server.remind_until = 0
        self.server.latest.clear()
        self.flush()
        self.journal.reset()
        self.playing.clear()
        self.current = None
        self.streak = 0
        self.next_alert = 30
        self.last_tick = time.monotonic()

    def flush(self):
        self.db.commit()
        self.last_flush=time.monotonic()

    def sample(self, now, process, idle):
        elapsed=now-self.last_tick
        self.last_tick=now
        before=self.current
        self.current=None
        self.playing.clear()
        if now-self.last_play>30:
            self.streak=0
            self.next_alert=30
        if not self.server.enabled or not 0<elapsed<3 or process in ("lockapp.exe","logonui.exe"):
            self.journal.reset()
            self.flush()
            return False
        day=date.today().isoformat()
        snapshots=self.server.latest.copy()
        for browser, snap in snapshots.items():
            if now-snap[0]>3.5:
                continue
            seen=set()
            for domain in snap[3]:
                key=site_key(domain)
                self.playing.add(key)
                self.db.execute("""INSERT INTO playback VALUES(?,?,?,?)
                    ON CONFLICT(day,source,host) DO UPDATE SET seconds=seconds+excluded.seconds""",
                    (day,browser,domain,elapsed))
                if key in seen:
                    self.db.execute("""INSERT INTO overlap VALUES(?,?,?,?)
                        ON CONFLICT(day,source,host) DO UPDATE SET seconds=seconds+excluded.seconds""",
                        (day,browser,key,elapsed))
                seen.add(key)
        title=path=""
        host=None
        if process in BROWSERS:
            source=BROWSERS[process]
            snap=snapshots.get(source)
            if not snap or now-snap[0]>3.5:
                if idle<=self.options["idle"]:
                    source, host="应用","未识别 · "+source
            elif not snap[5] and snap[1] and (idle<=self.options["idle"] or snap[1] in snap[3]):
                _,host,title,_,path,_=snap
        elif process and idle<=self.options["idle"] and process not in ("pythonw.exe","python.exe"):
            source,host="应用",process
        if host:
            key=site_key(host)
            rule=classify(self.options["rules"],host,title,path,source=="应用")
            kind=self.labels.get((host,title),rule or category(host,title))
            effective=self.rules.get(key,kind)
            self.current=(source,host,title,effective)
            # Separate a rule's result from the original title without saving URL paths.
            stored=title if not rule else title+"\x1f"+kind
            self.db.execute("""INSERT INTO usage VALUES(?,?,?,?,?,?)
                ON CONFLICT(day,source,host,title) DO UPDATE SET
                seconds=seconds+excluded.seconds,kind=excluded.kind""",
                (day,source,host,stored,kind,elapsed))
            self.journal.add(effective,elapsed,day,time.localtime().tm_hour)
        else:
            self.journal.reset()
        if before!=self.current or now-self.last_flush>=5:
            self.flush()
        if self.current and self.current[3]=="娱乐":
            self.streak+=elapsed
            self.last_play=now
            if self.streak>=self.next_alert:
                self.next_alert=120 if self.next_alert==30 else self.next_alert+180
                return True
        return False

    def connections(self):
        now=time.monotonic()
        return {browser:("已暂停" if not self.server.enabled else
                         "离线" if now-self.server.latest.get(browser,(-100,))[0]>5 else
                         "已连接" if browser in self.server.modern else "请重载")
                for browser in BROWSERS.values()}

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
            if host=="bilibili.com" and not detail["total"]:
                detail["legacy"]=True
            item["media"] += seconds
            detail["media"] += seconds
        for source,key,extra in self.db.execute("""SELECT source,host,sum(seconds) FROM overlap
                WHERE day BETWEEN ? AND ? GROUP BY source,host""",(dates[-days],dates[-1])):
            item=sites.get((source,key))
            if item:
                item["media"]=max(0,item["media"]-extra)
        for (source,key),item in sites.items():
            item["sources"] = [source]
            item["override"] = self.rules.get(key)
            item["total"] = sum(item["times"])
        rows = sorted(sites.values(), key=lambda item: (-item["total"], -item["media"], item["host"]))
        browsers = self.connections()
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
        self.next_alert = 30

    def relabel(self, host, title, kind):
        self.labels[host, title] = kind
        with self.db:
            self.db.execute("INSERT OR REPLACE INTO labels VALUES(?,?,?)", (host, title, kind))
            self.db.execute("UPDATE usage SET kind=? WHERE host=? AND (title=? OR substr(title,1,?)=?)",
                            (kind, host, title, len(title)+1,title+"\x1f"))
        self.streak = 0
        self.next_alert = 30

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
