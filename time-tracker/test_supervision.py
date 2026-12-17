import unittest
import tempfile
from datetime import date
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from study import Monitor
from review import validate
from window import Studio


class Supervision(unittest.TestCase):
    def setUp(self):
        self.server = SimpleNamespace(enabled=True, latest={}, modern={"Edge"},
                                      web=False, allow_until=0, intervention=[], remind_until=0)
        self.m = Monitor(self.server, ":memory:")
        self.addCleanup(self.m.db.close)
        self.now = self.m.last_tick

    def sample(self, host="example.org", media=(), idle=0, excluded=False, path="/"):
        self.now += 1
        self.server.latest["Edge"] = (self.now, host, "demo", set(media), path, excluded)
        return self.m.sample(self.now, "msedge.exe", idle)

    def test_overlap(self):
        for _ in range(60):
            self.sample("www.bilibili.com", ["live.bilibili.com","www.bilibili.com"])
        row = self.m.summary()["rows"][0]
        self.assertEqual((row["total"],row["media"]),(60,60))
        self.assertEqual(sum(x["media"] for x in row["domains"].values()),120)

    def test_idle_and_privacy(self):
        self.sample(idle=240)
        self.sample(excluded=True)
        self.assertEqual(self.m.summary()["rows"],[])
        self.sample(media=["example.org"],idle=240)
        self.assertEqual(self.m.summary()["rows"][0]["total"],1)
        self.server.latest.clear()
        self.m.sample(self.now+1,"msedge.exe",0)
        self.assertIn("未识别",self.m.current[1])
        self.m.enable(False)
        self.assertEqual(self.m.connections()["Edge"],"已暂停")

    def test_learning(self):
        self.m.options = validate({"rules":[
            {"field":"path","match":"/course","kind":"学习"},
            {"field":"regex","match":"demo","kind":"娱乐"}]})
        for _ in range(7):
            self.sample(path="/course")
        for _ in range(4):
            self.sample()
        self.sample(path="/course")
        self.assertEqual(self.m.summary()["rows"][0]["times"],[8,4,0])
        s=self.m.journal.snapshot(120)
        self.assertEqual((s["study"],s["longest"],s["count"],s["away"],s["average"]),(8,7,1,4,4))
        with tempfile.TemporaryDirectory() as folder:
            paths=[self.m.journal.export(folder,120) for _ in range(2)]
            self.assertNotEqual(*paths)
            self.assertNotIn("example.org",Path(paths[0]).read_text(encoding="utf8"))

    def test_page_rules_and_manual_override(self):
        self.m.options=validate({"rules":[
            {"field":"page","match":"example.org/course","kind":"学习"},
            {"field":"domain","match":"example.org","kind":"娱乐"}]})
        self.sample(path="/course")
        self.sample(path="/course2")
        self.assertEqual(self.m.summary()["rows"][0]["times"],[1,1,0])
        self.m.classify_site("example.org","其他")
        self.assertEqual(self.m.summary()["rows"][0]["times"],[0,0,2])
        with self.assertRaises(ValueError):
            validate({"rules":[{"field":"regex","match":"[","kind":"学习"}]})

    def test_batch(self):
        with patch("study.time.monotonic", side_effect=lambda:self.now):
            self.m.last_flush=self.now
            self.sample()
            self.sample()
            self.assertTrue(self.m.db.in_transaction)
            for _ in range(4):
                self.sample()
            self.assertFalse(self.m.db.in_transaction)
            self.sample()
            self.m.enable(False)
            self.assertFalse(self.m.db.in_transaction)

    def test_preferences(self):
        with tempfile.TemporaryDirectory() as directory:
            studio=Studio.__new__(Studio)
            studio.settings=Path(directory)/"preferences.json"
            studio.server=self.server
            studio.monitor=self.m
            studio.options=validate({})
            studio.server.size=180
            studio.server.browser_options={"Edge":True,"Chrome":True}
            studio.send=lambda *_:None
            studio.refresh=lambda:None
            studio.execute("options",dict(folder=directory,goal=70,auto=True))
            studio.execute("petHidden",True)
            studio.execute("dnd",True)
            import json
            saved=json.loads(studio.settings.read_text(encoding="utf8"))["options"]
            self.assertTrue(saved["petHidden"] and saved["dnd"] and saved["auto"])
            self.assertEqual(saved["goal"],70)
            self.assertEqual(Path(studio.execute("export",None)["path"]).parent,Path(directory))

    def test_stages(self):
        alerts=[i for i in range(1,301) if self.sample("bilibili.com")]
        self.assertEqual(alerts,[30,120,300])

    def test_intervention(self):
        studio=Studio.__new__(Studio)
        studio.focus=SimpleNamespace(phase="idle",paused=None,update=lambda:None,snapshot=lambda:{})
        studio.options=validate({"block":True})
        studio.report_day=date.today()
        studio.process=SimpleNamespace(pid=1)
        studio.monitor=self.m
        studio.server=self.server
        studio.refresh=lambda:None
        studio.send=lambda *_:None
        self.m.streak=599
        self.m.last_play=self.now
        self.m.next_alert=660
        self.server.latest["Edge"]=(self.now,"example.org","demo",set(),"/",False)
        self.m.rules["example.org"]="娱乐"
        with patch("window.foreground",return_value="msedge.exe"),patch("window.idle_seconds",return_value=0),patch("window.time.monotonic",return_value=self.now+1):
            studio.tick()
        self.assertEqual(self.server.intervention,["example.org"])
        studio.execute("allow",300)
        self.assertEqual(self.server.intervention,[])
        self.assertEqual(self.m.streak,0)
