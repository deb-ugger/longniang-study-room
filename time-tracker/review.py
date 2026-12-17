"""Local-only daily aggregates. No browsing history is written to Markdown."""
from datetime import date, timedelta
from pathlib import Path
import time
import regex

DEFAULTS = dict(goal=120, idle=180, block=False, auto=False, folder="", rules=[], dnd=False, petHidden=False)


def validate(values, *, restoring=False):
    if not isinstance(values, dict) or set(values)-DEFAULTS.keys():
        raise ValueError("无效的设置")
    cfg = {**DEFAULTS, **values}
    for key in ("auto", "block", "dnd", "petHidden"):
        if type(cfg[key]) is not bool:
            raise ValueError("开关必须为布尔值")
    for key, maximum in (("goal", 1440), ("idle", 3600)):
        if type(cfg[key]) is not int or not 1 <= cfg[key] <= maximum:
            raise ValueError("目标应为 1–1440 分钟，闲置时间应为 1–3600 秒")
    folder = cfg["folder"]
    if not isinstance(folder, str) or (folder and (not Path(folder).is_absolute() or folder.startswith(("\\", "//")))):
        raise ValueError("请选择本机文件夹")
    if not restoring and folder and not Path(folder).is_dir():
        raise ValueError("请选择已有的本机目录")
    if not isinstance(cfg["rules"],list) or len(cfg["rules"])>40:
        raise ValueError("最多支持 40 条规则")
    for rule in cfg["rules"]:
        if (not isinstance(rule,dict) or rule.get("field") not in ("domain","page","path","title","regex","app")
                or rule.get("kind") not in ("学习","娱乐","其他") or not isinstance(rule.get("match"),str)
                or not 1<=len(rule["match"].strip())<=160):
            raise ValueError("请检查分类规则，匹配内容为 1–160 字")
        if rule["field"]=="regex":
            try:
                regex.compile(rule["match"],regex.I)
            except regex.error as exc:
                raise ValueError("正则表达式无效") from exc
    cfg["rules"]=[dict(field=r["field"],match=r["match"].strip(),kind=r["kind"]) for r in cfg["rules"]]
    return cfg


def classify(rules, host, title, path, app):
    budget = time.monotonic()+.012
    for rule in rules:
        if time.monotonic()>=budget:
            break
        field = rule["field"]
        pattern = rule["match"].strip()
        text = pattern.lower()
        if app != (field=="app"):
            continue
        try:
            if ((field=="app" and host.lower()==text)
                    or (field=="domain" and (host==text or host.endswith("."+text)))
                    or (field=="title" and text in title.lower())
                    or (field=="page" and host+path==pattern.removeprefix("https://").removeprefix("http://"))
                    or (field=="path" and text in (host+path).lower())
                    or (field=="regex" and regex.search(pattern,host+path+" "+title,regex.I,timeout=.003))):
                return rule["kind"]
        except TimeoutError:
            continue


class Journal:
    def __init__(self, db):
        self.db=db
        db.execute("""CREATE TABLE IF NOT EXISTS daily_review(
            day TEXT, hour INTEGER, study REAL, longest REAL, distractions INTEGER,
            away REAL, returns INTEGER, returned REAL, PRIMARY KEY(day,hour))""")
        self.day=""
        self.reset()

    def reset(self):
        self.run=0
        self.away=None

    def add(self, kind, seconds, day, hour):
        if self.day!=day:
            self.day=day
            self.reset()
        learning=kind=="学习"
        start=kind=="娱乐" and self.run>0
        if start:
            self.away=0
        back=learning and self.away is not None
        self.run=self.run+seconds if learning else 0
        if not learning and self.away is None:
            return
        if self.away is not None and not learning:
            self.away+=seconds
        self.db.execute("""INSERT INTO daily_review VALUES(?,?,?,?,?,?,?,?)
            ON CONFLICT(day,hour) DO UPDATE SET study=study+excluded.study,
            longest=max(longest,excluded.longest),distractions=distractions+excluded.distractions,
            away=away+excluded.away,returns=returns+excluded.returns,returned=returned+excluded.returned""",
            (day,hour,seconds if learning else 0,self.run,int(start),0 if learning else seconds,
             int(back),self.away if back else 0))
        if back:
            self.away=None

    def snapshot(self, goal, day=None):
        day=day or date.today()
        hours=[0.]*24
        longest=count=away=returns=returned=0
        rows=self.db.execute("SELECT hour,study,longest,distractions,away,returns,returned FROM daily_review WHERE day=?", (day.isoformat(),))
        for h,s,l,c,a,r,t in rows:
            hours[h]=s
            longest=max(longest,l)
            count+=c
            away+=a
            returns+=r
            returned+=t
        streak=0
        cursor=day if sum(hours)>0 else day-timedelta(days=1)
        for (d,) in self.db.execute("SELECT DISTINCT day FROM daily_review WHERE day<=? AND study>0 ORDER BY day DESC",(cursor.isoformat(),)):
            if cursor.isoformat()!=d:
                break
            streak+=1
            cursor-=timedelta(days=1)
        return dict(day=day.isoformat(),hours=hours,study=sum(hours),goal=goal,longest=longest,
                    count=count,away=away,average=returned/returns if returns else None,streak=streak)

    def export(self, folder, goal, day=None):
        dest=Path(folder)
        if not dest.is_dir():
            raise ValueError("导出目录不存在")
        s=self.snapshot(goal,day)
        def duration(n):
            return "暂无" if n is None else f"{int(n)//60} 分 {int(n)%60} 秒"
        stamp=s["day"]
        lines=[f"# 龙娘自习室 · {stamp}", "",
               f"- 有效学习 {duration(s['study'])}，目标 {goal} 分钟，完成 {s['study']/60/goal:.0%}",
               f"- 最长连续学习 {duration(s['longest'])}，连续学习 {s['streak']} 天",
               f"- 分心 {s['count']} 次，累计 {duration(s['away'])}，平均回归 {duration(s['average'])}",
               "", "## 学习时段", ""]
        lines.extend(f"- {h:02d} 时　{duration(n)}" for h,n in enumerate(s["hours"]) if n)
        lines.extend(["","## 今日回顾","","- 今天学会了什么？","- 哪里容易出错？","- 明天从哪里继续？"])
        for i in range(1000):
            suffix=f"-{i}" if i else ""
            target=dest/f"龙娘复盘-{stamp}{suffix}.md"
            try:
                with target.open("x",encoding="utf8") as stream:
                    stream.write("\n".join(lines)+"\n")
                return str(target)
            except FileExistsError:
                continue
        raise ValueError("同名笔记过多")
