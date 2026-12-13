"""Resolve icons only for applications and sites present in the local report."""
import base64
from contextlib import closing
import os
from pathlib import Path
import re
import sqlite3
import time
import winreg

import psutil

BROWSER_EXE = {"Edge": "msedge.exe", "Chrome": "chrome.exe"}
PROFILES = {"Edge": "Microsoft/Edge", "Chrome": "Google/Chrome"}


def programs():
    paths = {}
    for process in psutil.process_iter(["name", "exe"]):
        name, exe = process.info["name"], process.info["exe"]
        if name and exe:
            paths[name.lower()] = exe
    return paths


def installed(name):
    if not re.fullmatch(r"[^\\/:]+\.exe", name, re.I):
        return None
    for hive in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
        try:
            value = winreg.QueryValue(hive, "Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\" + name)
            return value.strip('"')
        except OSError:
            continue


def local_executable(value):
    # Never probe network paths from Windows' application history.
    if not value or not re.match(r"^[a-zA-Z]:\\", value):
        return False
    try:
        return Path(value).is_file()
    except OSError:
        return False


def package_executable(name):
    packages = r"Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\Repository\Packages"
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, packages) as key:
            for i in range(winreg.QueryInfoKey(key)[0]):
                package = winreg.EnumKey(key, i)
                if name[:-4] not in package.split("_")[0].lower():
                    continue
                with winreg.OpenKey(key, package) as entry:
                    root = winreg.QueryValueEx(entry, "PackageRootFolder")[0]
                for folder in ("", "app", "bin"):
                    path = str(Path(root) / folder / name)
                    if local_executable(path):
                        return path
    except OSError:
        return None


def application_paths(names):
    running = programs()
    found = {}
    windows = Path(os.environ["SystemRoot"])
    for name in names:
        if not re.fullmatch(r'[^\\/:*?"<>|]+\.exe', name, re.I):
            continue
        for candidate in (running.get(name), installed(name), str(windows/"System32"/name), str(windows/name)):
            if local_executable(candidate):
                found[name] = candidate
                break
    missing = names - found.keys()
    if missing:
        try:
            key = r"Software\Classes\Local Settings\Software\Microsoft\Windows\Shell\MuiCache"
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, key) as cache:
                for i in reversed(range(winreg.QueryInfoKey(cache)[1])):
                    path, _, _ = winreg.EnumValue(cache, i)[0].rpartition(".")
                    name = path.rpartition("\\")[2].lower()
                    if name in missing and local_executable(path):
                        found[name] = path
                        missing.remove(name)
                        if not missing:
                            break
        except OSError:
            pass
    for name in missing:
        if re.fullmatch(r'[\w .-]+\.exe', name, re.I):
            path = package_executable(name)
            if path:
                found[name] = path
    return found


def favicon(source, host):
    if not re.fullmatch(r"[a-zA-Z0-9.-]{1,253}", host):
        return None
    choices = [host, "www." + host]
    if host == "bilibili.com":
        choices.insert(0, "live.bilibili.com")
    for browser in dict.fromkeys([source, *PROFILES]):
        if browser not in PROFILES:
            continue
        folder = Path(os.environ["LOCALAPPDATA"]) / PROFILES[browser] / "User Data"
        for path in [folder/"Default/Favicons", *folder.glob("Profile */Favicons")]:
            if not path.is_file():
                continue
            try:
                with closing(sqlite3.connect(path.as_uri()+"?mode=ro&immutable=1",uri=True,timeout=.05)) as db:
                    for domain in choices:
                        for protocol in ("https://","http://"):
                            prefix = protocol + domain
                            row = db.execute("""SELECT b.image_data FROM icon_mapping m
                                JOIN favicon_bitmaps b ON b.icon_id=m.icon_id
                                WHERE m.page_url>=? AND m.page_url<? AND b.width BETWEEN 12 AND 256
                                AND length(b.image_data) BETWEEN 50 AND 98304
                                ORDER BY abs(b.width-32), b.last_updated DESC LIMIT 1""",
                                (prefix+"/",prefix+"0")).fetchone()
                            if row and row[0].startswith(b"\x89PNG"):
                                return "data:image/png;base64," + base64.b64encode(row[0]).decode("ascii")
            except sqlite3.Error:
                continue


class IconCache:
    def __init__(self):
        self.checked = {}

    def resolve(self, rows):
        now = time.monotonic()
        wanted = {("应用", key) for key in BROWSER_EXE}
        wanted.update((item["source"],item["host"]) for item in rows)
        pending = {BROWSER_EXE.get(host, host).lower() for source, host in wanted
                   if source == "应用" and self.checked.get((source, host), 0) <= now}
        paths = application_paths(pending) if pending else {}
        result = []
        for source, host in sorted(wanted):
            if self.checked.get((source,host),0) > now:
                continue
            if source == "应用":
                name = BROWSER_EXE.get(host,host).lower()
                icon = paths.get(name)
                if icon:
                    assets = Path(icon).parent.parent / "Assets"
                    logo = assets / "Square44x44Logo.targetsize-48_altform-unplated.png"
                    try:
                        if logo.is_file() and (assets.parent / "AppxManifest.xml").is_file():
                            icon = "data:image/png;base64," + base64.b64encode(logo.read_bytes()).decode("ascii")
                    except OSError:
                        pass
            else:
                icon = favicon(source,host)
            self.checked[source,host] = now + (3600 if icon else 60)
            if icon:
                result.append(dict(source=source, host=host, icon=icon))
        return result
