# 龙娘自习室

面向 Windows 的学习计时工具。打开自习室后，龙娘会陪你学习，记录前台应用和浏览器用时，也能在专注期间提醒你离开分心的网站。

## 日常使用

- **计时与复盘**　启动后自动开始监督。主界面显示今天和近七天的学习、娱乐和其他用时，点击分类可以修正归类。
- **浏览器统计**　Edge 和 Chrome 分组显示，同一站点的多个页面合并统计。B 站可以展开查看主站和直播间。媒体播放时长单列，避免把副屏播放重复计入前台总时间。
- **深度专注与番茄钟**　可设置专注时长、休息时长、轮数和需要拦截的网站。暂停或进入休息阶段时，解除本轮网站限制。
- **互动桌宠**　支持常驻桌面和仅网页两种模式。右键选择动作、尺寸或显示器。轻放时停在原地，甩动时触发弹跳或滑翔。全屏播放或游戏时，桌宠在相应屏幕上隐藏。
- **本机控制**　通过命令行、Python 或本机 HTTP 接口控制计时、查询统计、切换桌宠和调整设置。详见 [API 使用说明](API.md)。

龙娘按电脑本地时间，在 06:00、09:00、12:00、14:00、18:00、23:00 切换清晨、上午、午间、下午、晚上和深夜的互动。桌面和网页共用点击回应、待机动作和分心提醒。桌面首次显示时会打招呼，网页打开新标签时不会重复问候。学习状态下切换时段只换动作，不弹问候气泡。

在扩展弹窗或统计页左侧点击「打开自习室」即可唤回桌面窗口。首次启动桌面端时会在当前 Windows 用户下注册专用的本地启动协议。自习室完全退出时，浏览器可能会询问是否允许打开外部应用。协议只能启动自习室，不接收网页传入的命令或参数。

## 在 Windows 上运行

建议使用 Windows 10/11 x64、Python 3.12、Node.js 24 和 PowerShell 7。请预留数 GB 磁盘空间用于依赖、视频和多尺寸缓存。

### 1. 获取源码和依赖

```powershell
git clone https://github.com/deb-ugger/longniang-study-room.git
cd longniang-study-room/time-tracker
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
npm install --include=optional --ignore-scripts
node node_modules/electron/install.js
npm run build
```

### 2. 准备桌宠动画

动画源素材由原作者单独发布。请从 [桌宠 v0.5.1 发布页](https://github.com/jingh12312-rgb/bailong-desktop-pet/releases/tag/v0.5.1) 获取 Windows x64 WebM 完整压缩包，保存为项目目录下的 `dist_study_data/pet.zip`。也可以在 PowerShell 中执行以下命令。

```powershell
New-Item -ItemType Directory -Force dist_study_data | Out-Null
curl.exe -fL --retry 3 -o dist_study_data/pet.zip https://github.com/jingh12312-rgb/bailong-desktop-pet/releases/download/v0.5.1/bailong-desktop-pet-v0.5.1-windows-x64-webm.zip
.\.venv\Scripts\python.exe smooth_clips.py
.\.venv\Scripts\python.exe build_sizes.py
.\.venv\Scripts\python.exe verify_clips.py --repair
```

渲染脚本会验证压缩包的 SHA-256 并读取动画。首次生成 24 个动作的多尺寸文件需要一些时间。后续启动时可直接使用已有缓存。升级旧缓存时，将第一条渲染命令改成 `python smooth_clips.py idle03 idle04 20` 可单独重建翻书、抱枕和比心，再按上面的步骤生成尺寸并校验。

### 3. 启动并连接浏览器

双击项目目录下的 **龙娘自习室.cmd**，或执行以下命令。

```powershell
.\.venv\Scripts\python.exe study.py
```

先启动一次自习室，等待本机配对文件和扩展素材就绪。在 Edge 的 `edge://extensions/` 和 Chrome 的 `chrome://extensions/` 分别开启开发人员模式，选择「加载解压缩的扩展」，指向项目的 `dist_prod` 文件夹。刷新需要统计的网页，检查自习室顶部的连接状态。

更新扩展源码后，重新执行 `npm run build`，启动自习室，再在扩展管理页重新加载扩展并刷新已打开的标签页。浏览器内部页、隐私窗口和白名单页面不计入常规站点统计。

## 常用命令

在仓库的 `time-tracker` 目录执行。以下示例依次查看运行状态、最近七天汇总、启动 25 分钟专注，以及列出可用命令。

```powershell
.\.venv\Scripts\python.exe -X utf8 control.py status
.\.venv\Scripts\python.exe -X utf8 control.py stats 7
.\.venv\Scripts\python.exe -X utf8 control.py focus.start '{"method":"focus","minutes":25}'
.\.venv\Scripts\python.exe -X utf8 control.py help
```

点击主窗口的 ×、按 Alt+F4 或在任务栏选择「关闭窗口」，自习室会隐藏到系统托盘并继续计时。单击任务栏右下角的龙娘托盘图标可恢复窗口，也可以通过桌宠右键菜单或浏览器扩展打开。若图标折叠在托盘中，点击任务栏的小箭头即可找到。点击「—」可最小化并保留任务栏图标。选择「退出自习室」并确认后，后台计时和桌宠会一起结束。

## 数据与隐私

本机服务监听 `127.0.0.1:17849`。监督开启时，扩展会向本机发送站点域名、页面标题及播放状态。桌面端读取前台应用、窗口状态和本地图标缓存。统计库、分类、配对和控制密钥保存在 `dist_study_data/`，扩展的运行数据还会保存在相应浏览器配置中。

`dist_prod/` 含本机配对信息，`dist_study_data/` 含使用记录。请勿公开这两个目录或将其打包分享。提交问题时请先遮盖截图里的个人信息、标题和访问记录。

## 代码与素材来源

浏览器部分基于 [Time Tracker](https://github.com/sheepzh/time-tracker-4-browser/tree/e493d3a692717c50227671c72536c60a78f23f35)，保留 [MIT 许可证和版权声明](LICENSE)。桌宠交互参考 [DSH-Pet](https://github.com/PC2005-cloud/dsh-pet/tree/main/dsh-pet) 和 [aboutme-pets](https://github.com/hunmer/aboutme-pets)。外部动画素材的使用范围以[原作者素材说明](https://github.com/jingh12312-rgb/bailong-desktop-pet/blob/main/ASSETS.md)为准。
