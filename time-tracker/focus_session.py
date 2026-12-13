"""Local clock shared by the dashboard, API and browser overlays."""
import math
import re
import time


def integer(value, low, high):
    if type(value) is not int or not low <= value <= high:
        raise ValueError(f"需要 {low} 到 {high} 之间的整数")
    return value


class Session:
    def __init__(self):
        self.phase = "idle"
        self.paused = None

    def start(self, config):
        if self.phase != "idle":
            raise ValueError("已有专注计时，请先结束当前计时")
        method = config.get("method", "focus")
        if method not in ("focus", "pomodoro"):
            raise ValueError("请选择 focus 或 pomodoro")
        self.method = method
        self.work = 60*integer(config.get("minutes", 25 if method == "pomodoro" else 45),1,360)
        self.rest = 60*integer(config.get("rest", 5),1,120)
        self.rounds = integer(config.get("rounds", 4),1,20) if method == "pomodoro" else 1
        hosts = config.get("sites", [])
        if not isinstance(hosts, list) or len(hosts)>50 or not all(
                isinstance(h,str) and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9.-]{0,252}",h) for h in hosts):
            raise ValueError("请填写域名，例如 bilibili.com")
        self.sites = list(dict.fromkeys(h.lower().strip(".") for h in hosts))
        self.round = 1
        self.phase = "focus"
        self.end = time.time()+self.work

    def advance(self):
        if self.phase == "focus" and self.round == self.rounds:
            self.phase = "idle"
            self.paused = None
            return "专注完成，辛苦啦！"
        if self.phase == "focus":
            self.phase = "break"
            self.end += self.rest
            return "休息时间，起来活动一下吧"
        self.phase = "focus"
        self.round += 1
        self.end += self.work
        return f"第 {self.round} 轮，继续加油！"

    def update(self):
        message = None
        while self.phase != "idle" and self.paused is None and self.end <= time.time():
            message = self.advance()
        return message

    def action(self, command, config):
        if command == "start":
            self.start(config)
        elif command == "stop":
            self.phase = "idle"
            self.paused = None
        elif self.phase == "idle":
            raise ValueError("当前没有计时")
        elif command == "pause" and self.paused is None:
            self.paused = max(0,self.end-time.time())
        elif command == "resume" and self.paused is not None:
            self.end = time.time()+self.paused
            self.paused = None
        elif command == "skip" and self.phase == "break":
            self.end = time.time()
            self.paused = None
            return self.advance()
        else:
            raise ValueError("当前阶段不支持该操作")

    def snapshot(self):
        if self.phase == "idle":
            return {"phase":"idle"}
        remaining = self.end-time.time() if self.paused is None else self.paused
        return dict(phase=self.phase,method=self.method,round=self.round,rounds=self.rounds,
                    remaining=max(0,math.ceil(remaining)),paused=self.paused is not None,
                    minutes=self.work//60,rest=self.rest//60,sites=self.sites)
