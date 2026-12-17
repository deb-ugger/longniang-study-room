"""Keep sampling independent of the Electron dashboard and its pet window."""
import ctypes
from datetime import date
from review import validate
import hashlib
import sys
import winreg
import json
import logging
import os
import queue
import secrets
import socket
import subprocess
import threading
from concurrent.futures import ThreadPoolExecutor
from local_icons import IconCache
from focus_session import Session, integer
from fullscreen import fullscreen_areas, restore_pet_layer
from control import COMMANDS, REACTIONS
from longniang import SIZES
import time

from study import ROOT, DATA, DIST, KINDS, BROWSERS, LocalServer, Monitor, foreground, idle_seconds, pairing_key


class Studio:
    def __init__(self, monitor):
        self.monitor = monitor
        self.server = monitor.server
        self.mode_file = DATA / "mode.txt"
        self.server.web = not self.mode_file.exists() or self.mode_file.read_text().strip() == "web"
        self.days = 1
        self.events = queue.SimpleQueue()
        self.channel = None
        self.mood = "idle"
        self.running = True
        self.icon_worker = ThreadPoolExecutor(max_workers=1)
        self.icons = None
        self.configure()
        self.start()

    def configure(self):
        self.focus = Session()
        self.visible = False
        self.autostart = False
        self.report_day = date.today()
        self.reported = None
        self.block_until=0
        self.server.focus = self.focus.snapshot()
        self.settings = DATA / "preferences.json"
        saved = json.loads(self.settings.read_text(encoding="utf8")) if self.settings.exists() else {}
        pet = DATA / "desktop-pet.json"
        last = json.loads(pet.read_text()) if pet.exists() else {}
        self.fullscreen = []
        self.server.size = saved.get("size", last.get("size",180))
        self.server.browser_options = {b:saved.get("browsers",{}).get(b,True) for b in BROWSERS.values()}
        self.options=validate(saved.get("options",{}),restoring=True)
        self.monitor.options=self.options
        self.server.pet_hidden=self.options["petHidden"]
        self.server.pet_events = []
        self.displays = []
        self.position = last
        self.view = {"filter":"全部","search":""}
        self.notice = None
        self.server.commands = self.events

    def save_preferences(self):
        temp = self.settings.with_suffix(".tmp")
        temp.write_text(json.dumps({"size":self.server.size,"browsers":self.server.browser_options,"options":self.options}),encoding="utf8")
        temp.replace(self.settings)

    def review(self):
        return self.monitor.journal.snapshot(self.options["goal"])

    def export_review(self, day=None):
        folder=self.options["folder"] or str(DATA/"reviews")
        if not self.options["folder"]:
            (DATA/"reviews").mkdir(exist_ok=True)
        try:
            return self.monitor.journal.export(folder,self.options["goal"],day)
        except OSError as exc:
            raise ValueError("无法写入复盘目录，请检查目录权限") from exc

    def auto_review(self, day):
        if not self.options["auto"] or self.reported==day:
            return
        if not self.monitor.journal.snapshot(self.options["goal"],day)["study"]:
            return
        marker=DATA/"review-day.txt"
        try:
            if marker.exists() and marker.read_text(encoding="utf8")==str(day):
                return
            self.export_review(day)
            self.reported=day
            marker.write_text(str(day),encoding="utf8")
        except (ValueError,OSError) as exc:
            self.send("error",str(exc))

    def status(self):
        return dict(enabled=self.server.enabled,mode="web" if self.server.web else "desktop",
                    browsers=self.server.browser_options,size=self.server.size,fullscreen=self.fullscreen,focus=self.focus.snapshot(),
                    displays=self.displays,position=self.position,view=self.view,days=self.days,
                    connections=self.monitor.connections(),options=self.options,autostart=self.autostart,review=self.review(),playing=sorted(self.monitor.playing),
                    current=self.monitor.current[1] if self.monitor.current else None,
                    extension=str(DIST),ready=self.channel is not None)

    def pet_event(self, command, value):
        self.send(command,value)
        if self.server.web:
            now = time.time()
            self.server.pet_events = [e for e in self.server.pet_events if now-e["at"]<6][-7:] + [
                dict(id=str(time.time_ns()),at=now,command=command,value=value)]

    def announce(self, message):
        if self.options["dnd"]:
            return
        self.pet_event("say",message)
        self.pet_event("react","18" if self.focus.phase=="idle" else "01")
        self.send("chime",message)

    def execute(self, command, value):
        if command=="help":
            return dict(commands=COMMANDS,reactions=REACTIONS)
        if command=="status":
            return self.status()
        if command=="review":
            return self.review()
        if command in ("dnd","petHidden"):
            command,value="options",{command:value}
        if command=="options":
            if not isinstance(value,dict):
                raise ValueError("设置必须是对象")
            self.options=validate({**self.options,**value},restoring="folder" not in value)
            self.monitor.options=self.options
            self.server.pet_hidden=self.options["petHidden"]
            self.save_preferences()
            self.send("show",not self.server.web and not self.server.pet_hidden)
            if self.options["dnd"]:
                self.send("dismiss")
                self.server.remind_until=0
            if not self.options["block"] or self.options["dnd"]:
                self.server.intervention=[]
        elif command=="autostart" and type(value) is bool:
            self.send(command,value)
        elif command=="export":
            path=self.export_review()
            self.send("notice","复盘已写入 "+path)
            return dict(ok=True,path=path)
        elif command=="allow" and value==300:
            self.server.allow_until=time.time()+300
            self.server.intervention=[]
            self.monitor.streak=0
            self.monitor.next_alert=30
        elif command in ("stats","days"):
            if value is None and command=="stats":
                value=self.days
            if type(value) is not int or value not in (1,7):
                raise ValueError("天数为 1 或 7")
            if command=="stats":
                return self.monitor.summary(value)
            self.days=value
        elif command=="enable" and isinstance(value,bool):
            if value!=self.server.enabled:
                self.monitor.enable(value)
                self.server.intervention=[]
                self.send("react","01" if value else "14")
                self.send("dismiss")
        elif command=="mode" and value in ("web","desktop"):
            self.mode_file.write_text(value)
            self.server.web=value=="web"
            self.server.pet_hidden=self.options["petHidden"]=False
            self.save_preferences()
            self.send("show",not self.server.web)
        elif command=="browsers" and isinstance(value,dict) and value:
            if not all(k in self.server.browser_options and isinstance(v,bool) for k,v in value.items()):
                raise ValueError("浏览器选项应为 Edge 或 Chrome 和布尔值")
            self.server.browser_options={**self.server.browser_options,**value}
            self.save_preferences()
        elif command=="size" and type(value) is int and value in SIZES:
            self.server.size=value
            self.save_preferences()
            self.send("size",value)
        elif command=="display" and type(value) is int and 1<=value<=len(self.displays):
            self.execute("mode","desktop")
            self.send("display",self.displays[value-1])
        elif command=="move" and isinstance(value,dict):
            self.pet_event("move",{k:integer(value[k],-50000,50000) for k in ("x","y")})
        elif command=="react" and isinstance(value,str) and (value in REACTIONS or value in REACTIONS.values()):
            self.pet_event("react",REACTIONS.get(value,value))
        elif command=="say" and isinstance(value,str) and 0<len(value)<=80:
            self.pet_event("say",value)
        elif command.startswith("focus."):
            if value is not None and not isinstance(value,dict):
                raise ValueError("请使用 JSON 设置计时")
            message=self.focus.action(command[6:],value or {})
            self.server.focus=self.focus.snapshot()
            if message:
                self.announce(message)
            elif command=="focus.start":
                self.pet_event("react","work04")
        elif command=="classify" and isinstance(value,dict) and isinstance(value.get("host"),str):
            if value.get("kind") not in (*KINDS,"自动") or not value["host"]:
                raise ValueError("无效分类")
            self.monitor.classify_site(value["host"],value["kind"])
        elif command in ("studying","dismiss"):
            if command=="studying" and self.notice:
                self.monitor.relabel(*self.notice,"学习")
            self.notice=None
            self.server.remind_until=0
            self.send("dismiss")
        elif command=="window" and value in ("open","hide","minimize","maximize","restore","guide","closeDialog","focus","menu"):
            self.send("window",value)
            if value=="open":
                return {"ok":True}
        elif command=="filter" and value in ("全部","网站","应用") or command=="search" and isinstance(value,str):
            self.view[command]=value
            self.send(command,value)
        elif command=="expand" and isinstance(value,dict) and isinstance(value.get("key"),str) and isinstance(value.get("expanded"),bool):
            self.send("expand",value)
        elif command in ("copy","folder") or command=="browser" and value in BROWSERS.values():
            self.send(command,value)
        elif command=="quit":
            if value is True:
                self.running=False
            else:
                self.send("window","confirmExit")
                return {"ok":True,"pendingConfirmation":True}
        else:
            raise ValueError("无效操作或参数")
        self.refresh()
        return {"ok":True}

    def start(self):
        token = secrets.token_hex(32)
        listener = socket.socket()
        listener.bind(("127.0.0.1", 0))
        listener.listen(1)
        listener.settimeout(18)
        binary = ROOT / "node_modules/electron/dist/electron.exe"
        env = dict(os.environ, DRAGON_LAUNCHER=os.path.join(os.path.dirname(sys.executable),"pythonw.exe"), DRAGON_PORT=str(listener.getsockname()[1]), DRAGON_TOKEN=token)
        if fullscreen_areas(None):
            env["DRAGON_QUIET_START"] = "1"
        env.pop("ELECTRON_RUN_AS_NODE", None)
        self.process = subprocess.Popen([str(binary), str(ROOT / "desktop/main.cjs")],
                                        cwd=ROOT, env=env, creationflags=subprocess.CREATE_NO_WINDOW)
        threading.Thread(target=self.listen, args=(self.process, listener, token), daemon=True).start()

    def listen(self, process, listener, token):
        try:
            with listener:
                conn, _ = listener.accept()
            with conn, conn.makefile("rb") as stream:
                conn.settimeout(12)
                if not secrets.compare_digest(stream.readline(128).strip(), token.encode()):
                    return
                conn.settimeout(None)
                for raw in stream:
                    self.events.put((process, conn, raw.strip()))
        except OSError:
            pass
        finally:
            self.events.put((process, None, b"closed"))

    def send(self, command, value=None):
        if self.channel:
            try:
                self.channel.sendall((json.dumps([command, value], ensure_ascii=False) + "\n").encode())
            except OSError:
                self.channel = None

    def refresh(self):
        current = self.monitor.current
        self.server.mood = "rest" if not self.server.enabled else "study" if current and current[3] == "学习" else "idle"
        if self.mood != self.server.mood:
            self.mood = self.server.mood
            self.send("mood", self.mood)
        review=self.review() if self.visible else None
        today=review["study"] if review else self.monitor.db.execute(
            "SELECT coalesce(sum(study),0) FROM daily_review WHERE day=?", (date.today().isoformat(),)
        ).fetchone()[0]
        self.send("pulse",dict(enabled=self.server.enabled, web=self.server.web,
                               dnd=self.options["dnd"],petHidden=self.server.pet_hidden,
                               study=today,focus=self.focus.snapshot()))
        if not self.visible:
            return
        snapshot = self.monitor.summary(self.days)
        snapshot.update(options=self.options,review=review,autostart=self.autostart)
        snapshot.update(size=self.server.size,browserOptions=self.server.browser_options,focus=self.focus.snapshot())
        self.send("stats", snapshot)
        if self.icons is not None and (self.icon_task is None or self.icon_task.done()):
            if self.icon_task is not None:
                try:
                    images = self.icon_task.result()
                except Exception:
                    logging.exception("Could not load local icons")
                    images = []
                if images:
                    self.send("icons", images)
            self.icon_task = self.icon_worker.submit(self.icons.resolve, snapshot["rows"])

    def handle(self, event, conn):
        if event == b"exit":
            self.running = False
            return
        if event == b"closed":
            self.channel = None
            return
        if event == b"ready":
            self.channel = conn
            self.icons = IconCache()
            self.icon_task = None
            self.send("mood", self.mood)
            self.fullscreen = fullscreen_areas(self.process.pid)
            self.send("fullscreen", self.fullscreen)
            self.send("size", self.server.size)
            self.send("show", not self.server.web and not self.server.pet_hidden)
            self.refresh()
            return
        command, value = json.loads(event)
        if command in ("panelVisible","autostartInfo"):
            if command=="panelVisible":
                self.visible=bool(value)
            else:
                self.autostart=bool(value)
            self.refresh()
            return
        if command == "petLayer":
            if (self.running and conn is self.channel and not self.server.web and not self.server.pet_hidden
                    and value["fullscreen"] == [list(rect) for rect in self.fullscreen]):
                restore_pet_layer(value["hwnd"], self.process.pid, self.fullscreen)
            return
        if command == "layoutInfo":
            self.displays = value["screens"]
            self.server.displays = [dict(title=f"屏幕 {index+1}", area=area) for index,area in enumerate(self.displays)]
            self.position = value["position"]
            return
        try:
            self.execute(command,value)
        except (ValueError, KeyError, TypeError, OSError) as exc:
            self.send("error",str(exc))

    def tick(self):
        message=self.focus.update()
        self.server.focus=self.focus.snapshot()
        if message:
            self.announce(message)
        today=date.today()
        if today!=self.report_day:
            self.auto_review(self.report_day)
            self.report_day=today
        monitor=self.monitor
        alert=monitor.sample(time.monotonic(), foreground(self.process.pid), idle_seconds())
        quiet=(self.options["dnd"] or self.focus.phase=="break" or self.focus.paused is not None
               or time.time()<self.server.allow_until)
        if quiet:
            monitor.streak=0
            monitor.next_alert=30
        if quiet or not self.server.enabled or not self.options["block"]:
            self.server.intervention=[]
        elif self.server.intervention and (time.monotonic()>=self.block_until or monitor.streak==0):
            self.server.intervention=[]
            monitor.streak=0
            monitor.next_alert=30
        elif not self.server.intervention and monitor.current and monitor.streak>=600 and monitor.current[3]=="娱乐":
            source,host,_,_=monitor.current
            if source in ("Edge","Chrome"):
                self.server.intervention=[host]
                self.block_until=time.monotonic()+300
        if alert and not quiet and not self.server.intervention:
            source,host,title,_=monitor.current
            self.notice=host,title
            if monitor.streak<120:
                self.pet_event("say","刚刚那一页，咱们还接得上吗？")
            elif self.server.web and source in ("Edge","Chrome"):
                self.server.remind_until=time.monotonic()+12
            elif monitor.streak<300 and not self.server.web and not self.server.pet_hidden:
                self.send("react","knock")
                self.send("say","敲敲桌子，回来接着学啦。")
            else:
                self.send("remind",int(monitor.streak//60))
        self.refresh()

    def serve(self):
        self.notice = None
        self.monitor.enable(True)
        next_tick = time.monotonic()+1
        next_screen_check = 0
        retries = 0
        while self.running:
            try:
                process, conn, event = self.events.get(timeout=max(0, min(next_tick,next_screen_check)-time.monotonic()))
                if process is None:
                    if conn.set_running_or_notify_cancel():
                        try:
                            conn.set_result(self.execute(*event))
                        except Exception as exc:
                            conn.set_exception(ValueError(str(exc)))
                elif process is self.process:
                    self.handle(event,conn)
            except queue.Empty:
                pass
            if self.running and self.process.poll() is not None:
                self.channel = None
                if retries >= 2:
                    raise RuntimeError("桌面窗口连续启动失败，请检查 pet-errors.log")
                retries += 1
                self.start()
            if time.monotonic() >= next_screen_check:
                screens = fullscreen_areas(self.process.pid)
                if screens != self.fullscreen:
                    self.fullscreen = screens
                    self.send("fullscreen",screens)
                next_screen_check = time.monotonic()+.25
            if time.monotonic() >= next_tick:
                self.tick()
                next_tick = time.monotonic()+1

    def close(self):
        self.monitor.flush()
        self.auto_review(self.report_day)
        self.icon_worker.shutdown(wait=False, cancel_futures=True)
        self.send("exit")
        try:
            self.process.wait(timeout=3)
        except subprocess.TimeoutExpired:
            self.process.terminate()


def register_launcher(key):
    # Windows receives a fixed command only. Never forward a URI as Python arguments.
    scheme = "longniang-" + hashlib.sha256(key.encode("ascii")).hexdigest()[:24]
    python = ROOT / "control.py"
    interpreter = os.path.join(os.path.dirname(sys.executable), "pythonw.exe")
    command = f'"{interpreter}" "{python}" launch'
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, "Software\\Classes\\" + scheme) as protocol:
        winreg.SetValueEx(protocol, "", 0, winreg.REG_SZ, "URL:龙娘自习室")
        winreg.SetValueEx(protocol, "URL Protocol", 0, winreg.REG_SZ, "")
        with winreg.CreateKey(protocol, r"shell\open\command") as target:
            winreg.SetValueEx(target, "", 0, winreg.REG_SZ, command)


def run():
    try:
        with LocalServer(pairing_key()) as server:
            try:
                register_launcher(server.key)
            except OSError:
                logging.warning("Could not register study launcher")
            monitor = Monitor(server, DATA / "study.db")
            studio = Studio(monitor)
            try:
                studio.serve()
            finally:
                studio.close()
                server.shutdown()
                monitor.db.close()
    except (OSError, RuntimeError) as error:
        ctypes.windll.user32.MessageBoxW(None, str(error), "龙娘自习室", 16)
