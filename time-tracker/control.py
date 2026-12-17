"""Authenticated loopback API and CLI for 龙娘自习室."""
import json
import secrets
import subprocess
import sys
import socket
import os
import time
from concurrent.futures import Future
from pathlib import Path
from urllib.request import Request, build_opener, ProxyHandler
from urllib.error import HTTPError, URLError

DATA = Path(__file__).resolve().parent / "dist_study_data"
TOKEN = DATA / "control.key"
BASE = "http://127.0.0.1:17849/api/"
COMMANDS = {
    "review":None,"export":None,"options":{"goal":120,"idle":180,"rules":[]},
    "dnd":True,"petHidden":True,"autostart":False,"allow":300,
    "help": None, "status": None, "stats": 1, "enable": True,
    "mode": "web | desktop", "browsers": {"Edge":True,"Chrome":True},
    "size": "120 | 150 | 180 | 225 | 270 | 320", "say": "回来啦",
    "react": "01", "move": {"x":120,"y":220}, "display":1,
    "focus.start": {"method":"focus | pomodoro","minutes":25,"rest":5,"rounds":4,"sites":[]},
    "focus.pause": None, "focus.resume":None, "focus.stop":None, "focus.skip":None,
    "days":"1 | 7", "classify":{"host":"example.org","kind":"学习 | 娱乐 | 其他 | 自动"},
    "filter":"全部 | 网站 | 应用", "search":"关键词",
    "expand":{"key":"Edge","expanded":True},
    "window":"open | hide | minimize | maximize | restore | guide | closeDialog | focus | menu",
    "browser":"Edge | Chrome", "copy":None, "folder":None,
    "studying": None, "dismiss": None, "quit": "null 弹窗确认，true 明确退出",
}
REACTIONS = {"招手":"01","得意":"05","贴贴":"08","傲娇":"09","小生气":"13","困倦":"14",
             "庆祝":"18","比心":"20","翻绘本":"idle03","抱枕头":"idle04","抱尾巴":"idle06",
             "看资料":"work04","写代码":"coding","拍尾巴":"tail","敲桌子":"knock",
             "伸懒腰":"stretch","撸猫":"cat","吐泡泡":"bubbles"}


def init_token():
    if not TOKEN.exists():
        with TOKEN.open("x",encoding="ascii") as stream:
            stream.write(secrets.token_hex(32))
    return TOKEN.read_text(encoding="ascii").strip()


def api(handler, command, write):
    server = handler.server
    def reply(code, payload):
        raw = json.dumps(payload,ensure_ascii=False).encode()
        handler.send_response(code)
        handler.send_header("Content-Type","application/json; charset=utf-8")
        handler.send_header("Cache-Control","no-store")
        handler.send_header("Content-Length",str(len(raw)))
        handler.end_headers()
        handler.wfile.write(raw)
    extension = handler.path == "/pet"
    if extension:
        if not handler.authorized():
            return reply(403,{"error":"Unauthorized"})
    elif (handler.headers.get("Host") != "127.0.0.1:17849" or handler.headers.get("Origin")
          or not secrets.compare_digest(handler.headers.get("Authorization","").encode(),
                                         ("Bearer "+server.control_key).encode())):
        return reply(403,{"error":"Unauthorized"})
    if not write and command not in ("help","status","stats","review"):
        return reply(405,{"error":"POST required"})
    try:
        body = {}
        if write:
            length = int(handler.headers.get("Content-Length","0"))
            if not 0 <= length <= 65536:
                raise ValueError("请求过大")
            body = json.loads(handler.rfile.read(length) or b"{}")
            if not isinstance(body,dict):
                raise ValueError("JSON object required")
        value = body.get("value")
        if extension:
            command = body.get("command")
            if command == "quit":
                value = None
            if command not in ("size","window","display","quit","allow") or (command=="window" and value!="open"):
                return reply(403,{"error":"Unsupported pet command"})
        if command not in COMMANDS:
            return reply(404,{"error":"Unknown operation"})
        if not server.commands:
            return reply(503,{"error":"Starting"})
        result = Future()
        server.commands.put((None,result,(command,value)))
        payload = result.result(timeout=4)
    except (ValueError,TypeError,KeyError) as exc:
        return reply(400,{"error":str(exc)})
    except TimeoutError:
        result.cancel()
        return reply(503,{"error":"Studio busy"})
    return reply(200,payload)


def call(command, value=None):
    if command == "help":
        return dict(endpoint=BASE,commands=COMMANDS,reactions=REACTIONS,
                    usage='python control.py <command> [JSON value] | python control.py launch')
    if command in ("launch","launch-hidden"):
        # Windows may take two seconds to reject a loopback connection.
        # Probe briefly; never spawn a duplicate in response to a busy live service.
        def listening():
            try:
                with socket.create_connection(("127.0.0.1",17849),timeout=.12):
                    return True
            except OSError:
                return False
        if listening():
            return call("status") if command=="launch-hidden" else call("window","open")
        env=os.environ.copy()
        if command=="launch-hidden":
            env["DRAGON_QUIET_START"]="1"
        child=subprocess.Popen([str(Path(sys.executable).with_name("pythonw.exe")),str(DATA.parent/"study.py")],
                               cwd=DATA.parent,env=env,creationflags=subprocess.CREATE_NO_WINDOW)
        deadline=time.monotonic()+10
        while time.monotonic()<deadline:
            time.sleep(.1)
            if listening():
                try:
                    state=call("status")
                    if state.get("ready"):
                        return state
                except HTTPError as exc:
                    if exc.code!=503:
                        raise
                except URLError:
                    pass
            if child.poll() is not None:
                break
        raise TimeoutError("启动超时")
    key = TOKEN.read_text(encoding="ascii").strip()
    request = Request(BASE+command, data=json.dumps({"value":value}).encode(),
                      headers={"Authorization":"Bearer "+key,"Content-Type":"application/json"})
    with build_opener(ProxyHandler({})).open(request,timeout=6) as response:
        return json.load(response)


if __name__ == "__main__":
    args = sys.argv[1:]
    action = args[0] if args else "help"
    argument = " ".join(args[1:])
    try:
        value = (argument if action in ("react","say","search") else json.loads(argument)) if argument else None
    except ValueError:
        value = argument
    try:
        print(json.dumps(call(action,value),ensure_ascii=False,indent=2))
    except HTTPError as exc:
        sys.exit(exc.read().decode())
    except OSError as exc:
        sys.exit(f"请确认龙娘自习室已启动。{exc}")
