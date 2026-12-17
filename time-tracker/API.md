# 龙娘自习室本机控制

在本目录打开 PowerShell，先运行 `python -X utf8 control.py status`。程序未启动时运行 `python control.py launch`。命令行会自动读取本地凭据。

```powershell
python -X utf8 control.py help
python -X utf8 control.py stats 7
python control.py mode web
python control.py browsers '{"Edge":true,"Chrome":false}'
python control.py size 270
python control.py react "翻绘本"
python control.py say "喝口水，回来接着看。"
python control.py focus.start '{"method":"pomodoro","minutes":25,"rest":5,"rounds":4,"sites":["douyin.com"]}'
python control.py focus.pause
python control.py focus.resume
python control.py focus.stop
```

## Python 和 HTTP

```python
from control import call
print(call("status"))
print(call("stats", 7))
call("focus.start", {"method": "focus", "minutes": 45})
```

HTTP 仅监听本机。发送 `POST http://127.0.0.1:17849/api/<命令>`，使用 `Authorization: Bearer <本地密钥>`，密钥取自 `dist_study_data/control.key`。请求体是 JSON，如 `{"value":270}` 或 `{"value":{"Edge":false}}`。无参数传 `{}`。查询 help、status、stats 也支持 GET。无效参数返回 400，认证失败返回 403。界面操作成功表示指令已交给本机服务，显示效果取决于当前窗口和网页是否在线。

| 命令 | 参数和作用 |
|---|---|
| help、status | 命令与表情清单、当前状态、屏幕、全屏区域、计时和浏览器连接 |
| stats、days | 1 或 7，分别查询记录、切换面板统计周期 |
| enable | true 开始监督，false 暂停监督。专注计时单独控制 |
| mode、browsers | web 或 desktop。浏览器名到布尔值的映射只控制网页宠物显示 |
| size | 120、150、180、225、270、320 物理像素，两端共用 |
| say、react | 最多 80 字或动作名，动作清单见 help |
| move、display | {"x":120,"y":220} 屏幕坐标或网页内位置。display 从 1 起，按 status 的 displays 顺序切到对应桌面 |
| focus.start | method 为 focus 或 pomodoro，minutes 为 1–360，rest 为 1–120，rounds 为 1–20。sites 可选，填写要拦截的域名数组，适用于启用扩展的普通网页 |
| focus.pause、focus.resume、focus.skip、focus.stop | 暂停、继续、跳过休息、结束。关闭整个自习室会结束计时 |
| classify | {"host":"example.org","kind":"学习"}，分类可用学习、娱乐、其他、自动 |
| filter、search | 全部、网站或应用，以及搜索文字 |
| expand | {"key":"Edge","expanded":true}，站点明细用 Edge/bilibili.com 这样的键 |
| window | open、hide（隐藏到系统托盘）、minimize（最小化到任务栏）、maximize、restore、guide、closeDialog、focus、menu |
| browser、copy、folder | 用 Edge 或 Chrome 打开扩展管理页、复制扩展目录、打开目录 |
| studying、dismiss | 将当前提醒对应的页面标为学习、关闭提醒 |
| quit | 默认弹出确认框。仅在明确要退出时传 true 直接退出。网页菜单始终要求确认。launch 是本地启动器命令 |

仅网页模式下，已连接浏览器会在可见普通网页上接收动作。首次安装或更新本地扩展时，在对应浏览器的扩展管理页加载或重新加载 dist_prod，再刷新已打开的网页。

## 稳定版复盘和设置

- `review` 查询今日复盘。hours 为 24 项秒数，study、longest、away、average 以秒为单位，average 在无完成的回归时为 null。count 为分心次数，streak 为连续学习天数。
- `options` 接受部分设置对象。goal 为 1–1440 分钟，idle 为 1–3600 秒。block、dnd、petHidden、auto 为布尔值，folder 为本机导出目录。rules 按顺序整体替换，最多 40 条，field 可选 domain、page、path、title、regex、app。正则匹配有超时限制。
- `export` 导出复盘，未设置目录时写入 dist_study_data/reviews，返回 path。已有同名文件自动编号。
- `allow 300` 暂时放行娱乐干预，不影响专注限制。`dnd`、`petHidden`、`autostart` 接受布尔值。开机自启状态以 Electron 回报的 status.autostart 为准。`launch-hidden` 是本地 CLI 的静默启动命令。

```powershell
python -X utf8 control.py review
python -X utf8 control.py options '{"goal":90,"rules":[{"field":"title","match":"网络课程","kind":"学习"}]}'
python -X utf8 control.py export
```
