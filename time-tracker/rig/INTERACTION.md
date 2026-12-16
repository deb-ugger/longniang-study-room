# 龙娘轻点、抚摸与连点交互设计

基于项目版本 `363d213` 的调研与改造决策。以下行为尚未实装。范围包括独立预览、正式桌宠和浏览器模式。保留目前的银白色 Q 版造型、双屏、全屏避让、轻放悬停和现有计时功能。

## 决策

沿用现有 WebGL 2 分层预览，先做一段可反复打断的「戳脸 → 再戳 → 躲开 → 偷看 → 摸头和好」。首次点击就要看得出碰的是哪边。点击、抚摸、拖拽各有明确意图。底层窗口、计时和存储留在原处。先用同一份交互代码驱动两个预览，再让正式版按能力接入。旧 WebM 留作兼容路径，不能同时绘制两只角色。

### 可复核的现场数据

| 检查 | 方法与结果 | 影响 |
|---|---|---|
| 连点 | 用 Node VM 加载原型的实际动作代码，以 10 ms 为步长回放 2.5 秒。一次点击与第 0、180、360、540、720 ms 各点一次，251 个时刻的眨眼、脸红、视线及头部中心全部相同 | 0.9 秒门限吞掉了后四次输入。只加随机台词无效 |
| 误拖 | 对网页预览的 setupMotion 输入间隔 80 ms 的水平位移序列。0→3→0 px 为点击，0→6→0 和 0→12→24→12→0 均进入拖动 | 按住滑动与现有拖拽冲突 |
| 命中 | 隔离 Chromium，500×410，DPR 1，透明度 ≥64/255 算可见，按 60 Hz 推进，检查第 1、10、19 帧及第 40～120 帧每隔 10 帧一次。第 20 帧开始展翼 | 待机时椭圆内约 40.16%～40.61% 是透明或低覆盖区域。飞行采样时有 0.26%～1.85% 的可见像素落在椭圆外。面积比例不能当作用户误点概率 |
| 正式版分歧 | [正式播放器输入](../src/shared/dragon/engine.ts)在失去指针捕获时按时段轮换固定片段。[桌面预览](desktop.cjs)和[网页预览](motion.js)都只传 click 布尔量 | 只改 [rig.js](rig.js) 无法知道触点，也无法改变正式版 |

回放检查关注控制参数，轮廓检查使用软件渲染结果。两者均不代表硬件帧率或真实用户偏好。

## 参考动作拆解

### 视频与实机

以下秒数相对于演示开头，来自片段抽帧，不能据此推算输入延迟。直链失效时可查看对应商店的功能区。

| 来源 | 观察 | 龙娘采用的做法 |
|---|---|---|
| [Desktop Mate 官方光标演示](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/3301060/extras/9f16b748b6c21df2600307e246881fe2.mp4?t=1797326605) · [商店](https://store.steampowered.com/app/3301060/Desktop_Mate/) | 约 0.25 秒出现心形，0.75～1.5 秒双手收向胸口、屈膝，1.5～3.5 秒抱手轻摆，3.75～5 秒张臂、回正。7～11.5 秒光标移向不同方向时换手伸出 | 一次触碰牵动手、肩、重心。光标方向决定哪边先动，短点不照搬整段时长 |
| [Desktop Mate 姿态演示](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/3301060/extras/da5de957cb50accca33a5abddc955058.mp4?t=1797326605) | 约 3.5～6.5 秒由抱胸转为双手叉腰，支撑重心变化。画面不足以判断触发按键 | 赌气用抱臂、侧身和眼神，避免仅靠红色符号 |
| [VPet 官方摸头演示](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1920960/extras/56c970c8c83219dbee41dbb812f98a1d.webm?t=1723439659) · [商店](https://store.steampowered.com/app/1920960/VPet/) | 约 1.5 秒闭眼缩肩，1.75 秒抬手抬脚，2～3.2 秒摇晃，约 3.4 秒张臂睁眼。第二次约 5.7～11.5 秒维持更久 | 起手只播一次，继续摸就维持，停手单独收势 |
| [VPet 摸头素材](https://github.com/LorisYounger/VPet/tree/main/VPet-Simulator.Windows/mod/0000_core/pet/vup/Touch_Head/Happy) · [作者演示动图](https://raw.githubusercontent.com/LorisYounger/VPet/main/README.assets/ss0.gif) | 开心摸头分 A、B、C 三段，共 3、12、2 张素材。帧文件标有 125 和 250 的不同停留值 | 停顿和重音有区别，持续阶段不必匀速摆动 |

日本的 [Desktop Mate 操作图解](https://freesoft-100.com/review/desktopmate.html) 也记录了光标追视和来回移动触发抚摸。[宝可梦 X/Y 官方互动说明](https://www.pokemon.co.jp/ex/xy/system/01.html)展示触碰偏好随角色和部位变化。[任天狗与猫说明书](https://www.nintendo.com/eu/media/downloads/games_8/quick_start_guide/QuickStartGuide_3DS_NintendogsAndCats_EN.pdf#page=12)将轻点、抚摸轮廓和道具操作分开。龙娘的偏好设为喜欢摸头，对碰角、拉尾巴比较敏感。

### 研究证据与适用边界

- [Frank、Stern、Resner，Socially Intelligent Virtual Petz，1997](https://cdn.aaai.org/Symposia/Fall/1997/FS-97-02/FS97-02-010.pdf) 的桌面宠物已经按部位、速度和当前心情组合反应。可作为交互变量的直接先例，不能据此确定本项目的阈值。
- [Shiomi，2024](https://pubmed.ncbi.nlm.nih.gov/39314690/) 的屏幕角色实验发现，参与者在感受评价上偏好触前反应。鼠标停留时试用一次轻微侧目。研究中的物理接近与桌面光标不同，要验证是否干扰学习。
- [Boucaud 等，AAMAS 2021](https://www.ifaamas.org/Proceedings/aamas2021/pdfs/p232.pdf) 将接触感知与结合情境的回应决策分开。这里只保留短期状态，不从点击推断用户真实情绪。
- [Andrist 等，ICMI 2012](https://graphics.cs.wisc.edu/Papers/2012/APMG12a/) 研究头眼协调与视线目标辨识。[Pejsa 等，2013](https://graphics.cs.wisc.edu/Papers/2013/PMG13/) 讨论夸张比例下的视线伪影。大眼角色左右眼独立限幅，目标过近时双眼保持近似平行，超出范围交给头部。
- [Disney Research，Realistic and Interactive Robot Gaze](https://la.disneyresearch.com/publication/realistic-and-interactive-robot-gaze/) 将注意目标选择和运动执行分层。应用到本项目，仅使用角色附近的指针事件，不需要摄像头、全局鼠标记录或联网。
- [Bickmore 等，长期互动中的行为变化](https://pmc.ncbi.nlm.nih.gov/articles/PMC3035950/) 第 4 节报告固定条件下的重复感更强，研究未分离语言和视觉变化各自的作用。采用同意图下有限变体，不以增加点击次数为目标。
- [Lasseter，SIGGRAPH 1987](https://users.cs.northwestern.edu/~animation/Lasseter_1987.pdf) 的预备、跟随、次要动作与节奏原则指导动作分镜。[Bollo，GDC 2018](https://www.gdcvault.com/play/1025331/Inertialization) 说明过渡可保留前一动作的运动趋势。沿用当前弹簧速度衔接，不声称实现了论文或演讲的完整算法。

### 开源源码和框架取舍

| 对照 | 可验证机制 | 本项目裁决 |
|---|---|---|
| VPet [手势识别](https://github.com/LorisYounger/VPet/blob/main/VPet-Simulator.Core/Display/Main.xaml.cs#L496-L549)、[摸头续播](https://github.com/LorisYounger/VPet/blob/main/VPet-Simulator.Core/Display/MainDisplay.cs#L155-L179) | 左键未按下时判断上、下区域内的横向往返。动作能续播 | 使用无按键抚摸，按住移动始终保留为搬动。用物理时间和相对距离判断，不按鼠标消息数量计数 |
| [Cubism 示例](https://github.com/Live2D/CubismWebSamples/blob/develop/Samples/TypeScript/Demo/src/lapplive2dmanager.ts#L51-L78)、[底层命中检测](https://github.com/Live2D/CubismWebFramework/blob/develop/src/model/cubismusermodel.ts#L271-L312) | 点头与身体触发不同反馈，底层包围盒可作初筛 | 龙角、尾巴和发丝有大块镂空，要再做透明度与前后遮挡检测 |
| [AIRI](https://github.com/moeru-ai/airi/blob/main/packages/stage-ui-live2d/src/components/scenes/live2d/Model.vue#L400-L435) | 处理空闲眼球曲线、注视、表情与眨眼之间的覆盖关系 | 分通道合成。表情闭眼时，自动眨眼不能把眼睛拉开 |
| pixi-live2d-display [动作优先级](https://github.com/guansss/pixi-live2d-display/blob/master/src/cubism-common/MotionState.ts#L78-L135)、[视线](https://github.com/guansss/pixi-live2d-display/blob/master/src/cubism-common/FocusController.ts#L37-L81) | 判断动作是否正在播放或已预约，限制视线跟随速度 | 同一动作续接，不因连点从头播放。额外保留短期变体历史 |
| DSH [点击与拖动](https://github.com/PC2005-cloud/dsh-pet/blob/41adc398ee51c7cd966e01f8d97a906c7a363199/dsh-pet/src/client/pet/motion/drag.ts#L410-L460)、[双视频](https://github.com/PC2005-cloud/dsh-pet/blob/main/dsh-pet/src/client/pet/card/view.ts#L99-L108) | 过滤拖动后的点击，配合首帧压缩动作，点击池选片 | 正式 WebM 版可借鉴首帧反馈，分层版直接叠加局部姿态 |
| [白龙开发说明](https://github.com/jingh12312-rgb/bailong-desktop-pet/blob/main/DEVELOPMENT.md)、[Aboutme-Pets](https://github.com/hunmer/aboutme-pets) | 前者保留透明视频解码与预加载，后者有图集逐帧预览 | 用于旧资源兼容与逐帧检查，不把缺边原片作为新模型的绑定母版 |
| Spine [多轨混合](https://uk.esotericsoftware.com/spine-applying-animations)、[多边形命中](https://us.esotericsoftware.com/spine-bounding-boxes)，[Rive 状态机](https://rive.app/features) | 动作按轨道或并行层叠加，可单独退出 | 复用设计方法。当前已有 GPU 网格和物理关节，尚无成套 Spine、Cubism 或 Rive 模型；引入新运行时不能自动补全手臂和眼睛 |

**选型结论**　先用现有渲染器验证，保留后续替换接口。如果首轮实测表明网格绑定和动作编辑拖累质量，就用同一组表情、护角动作和命中用例做 Spine/Cubism 样片对比。若瓶颈出在绘制或窗口合成，另做 GPU/窗口基准。轻点反馈不依赖 Python、SQLite 或网络，不把后端重写排到它前面。

## 角色表演

以下时间均为第一轮调校起点，依据本角色姿态拟定。以画面左右为准。所有反应先用身体说清楚，默认不弹话、不加音效。

| 动作 | 第一拍 | 主动作 | 收尾和被再碰时的反应 |
|---|---|---|---|
| 鼠标在近处减速 | 瞳孔先移一点 | 头微转，耳饰晚一点摆 | 指针停住一会就回到原事，快速路过不追 |
| 轻点头发 | 头顶顺势压低，肩膀缩一下 | 抬眼望来，轻轻偏头 | 没再动就抬头，开始抚摸则接入循环 |
| 摸头 | 眼睛半眯，贴近来手 | 发梢跟随触点，肩膀放松，尾尖做慢弧线 | 手停后再蹭半下，睁眼、看回来；只续中段 |
| 点左脸或右脸 | 对应侧先眯眼，脸向远离指针的一侧偏移 | 视线回扫，嘴角短暂抿起 | 第一次带疑惑；再戳才低头、脸红、捏住袖口 |
| 碰龙角 | 同侧眉毛抬起，头避开 | 同侧手护角，翼根微张 | 先从手边看你，再松手；重复碰时保持护角 |
| 碰翅膀 | 同侧翼根折一下 | 翼尖滞后抖一下，头回看 | 飞行时只允许轻微局部反馈，不改变轨迹 |
| 碰尾巴 | 尾尖先收，视线随后跟去 | 尾巴绕向身体，肩膀转过去 | 放松时尾尖最后伸出，连续戳会护住 |
| 快速连戳 | 每下都有同侧小反应 | 皱眉、鼓脸、抬手挡，达到上限后保持 | 停手后从袖口上方偷看一次；轻抚可提前缓和 |

**首个样片的导演稿**　点击画面左脸时，按下后的第一帧给局部受力反馈。松开确认轻点后约 0～100 ms 左眼微眯、头向右让，100～280 ms 目光回到左边，280～650 ms 挑眉停一下，随后回正。若在回正前再碰，从已有速度接着躲，眼神短暂移开，红晕和手部滞后出现。快速再戳时抬左袖挡住。停手后先露眼睛，再放下袖子，最后耳饰和尾巴收稳。镜像输入只镜像动作方向，保留发饰和明暗的原有朝向。第一版不做背身转圈，不把闭眼害羞强加给每次触碰。

## 工程实现

### 命中与事件

1. 将网页 client 坐标经画布实际矩形转入 500×410 模型空间。桌面点击使用窗口内坐标；窗口搬动和速度使用屏幕坐标，不能用移动中的局部坐标估算甩出速度。DPR 只用于绘制采样。每次按下固定目标，直到释放或取消。
2. 记录每个已绘制部件当帧的顶点、UV、包围盒、顺序与左右侧。逆绘制顺序先筛包围盒，再用三角形重心坐标还原 UV。贴图载入时一次性缓存 Alpha，头部再用局部多边形区分头发、角和左右脸。命中衣袖就不再戳到被遮住的尾巴。不要每次移动都同步 [GPU 读回](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices)。
3. 区分「可以看向鼠标」与「可以挡住底层点击」。桌面利用 [Electron 鼠标穿透与移动转发](https://www.electronjs.org/docs/latest/tutorial/custom-window-interactions)，只在命中状态变化时切换；网页正式层默认穿透，在捕获阶段更新有效命中区域，实测底层按钮能否正常点击。禁止事后伪造点击。按住期间保持捕获，松开后重新判断。
4. 使用 [Pointer Events](https://www.w3.org/TR/pointerevents3/) 统一处理。按下只给可撤回的即时反馈；匹配的 pointerup 才能确认轻点。pointercancel、意外 lostpointercapture、失焦或隐藏一律清状态，不发轻点、不抛掷。正常释放后浏览器补发的 lostpointercapture 不重复结算。

### 手势与行为合成

- **指针未按键**　只在头发带内累积相对运动，排除龙角。初值为 900 ms 内两个有效折返，每段横向距离至少为可见头宽的 12%，忽略小于 2% 的抖动。一次横穿不触发。离区约 200 ms 或静止 300 ms 开始收势。只对鼠标或支持悬停的笔开放；触屏先保留点按和拖动，避免劫持页面滚动。
- **按键期间**　左键移过 5 个显示像素即拖动，点和拖互斥。释放前停稳约 90 ms 则悬停。快捷甩出采用同一个末段速度估计器，先以 450 显示像素/秒作为抛掷调试值。保留正式版弹跳与展翼分支，预览仍可固定试飞。右键菜单与中键试飞不参与累计。
- **短期记忆**　移除 900 ms 全局拒绝。每次确认轻点都打入一个有界的小反应。按最近命中部位和间隔累计强度，例如每次先按 1 秒半衰期衰减，再加 1，封顶 4。初始阈值 1.5 和 2.5，跨阈值才升级主姿态。0、180、360、540、720 ms 连戳约为 1、1.88、2.66、3.35、3.96。强度回落不倒放前序动作，另走偷看与放松。相同部位优先续接，换部位立即更换小反馈；同意图至少两种变体时避开上一次。有界叠加避免疯狂点按令离屏或积压动作。状态仅驻内存，不保存轨迹。
- **分通道**　位移由拖动、抛掷、落地独占。躯干和双手由当前主姿态控制，脸颊、眼睑、眉毛、嘴、视线分开控制。最终睁眼比例按左右眼分别取表情开度乘自然眨眼开度。眼神和头部各自限速，飞行时禁止大幅护角和扭身。发、翼尖、耳坠、尾尖最后更新，继承上一时刻的位置与速度；转场不将角色归零。睡眠、专注状态降低主动追视和大动作，监督提示仍可见。
- **时间**　行为按单调时钟计算，固定步长只积分物理。快速连点允许同帧合并视觉冲量，但事件计数和方向不能丢。恢复可见时按真实间隔清理过期互动，禁止补播离开期间的动作。

### 文件与资源清单

以下新增模块是拟议接口，路径相对于 time-tracker。

| 顺序 | 位置 | 改动内容 |
|---|---|---|
| P0 | [rig/preload.cjs](preload.cjs)、[rig/desktop.cjs](desktop.cjs)、[rig/motion.js](motion.js) | 统一事件字段 kind、pointerId、buttons、局部点、屏幕点、时间。取消 click 布尔量作为唯一输入。拖动时仅发送必要的窗口位移，保留现有 IPC 来源校验 |
| P0 | [rig/mesh.js](mesh.js) 与新增 rig/hit.js | 绘制前保留每个部件的顶点快照，防止下一层覆盖同一数组。提供反算、Alpha 与分区测试及可开关的命中调试叠层 |
| P0 | 新增 rig/gestures.js、rig/reactions.js | 前者仅判断手势，后者输出反应阶段、左右侧、强度和目标姿态。输入回放使用同一套纯函数与可控时钟 |
| P0 | [rig/rig.js](rig.js) 与 [rig/export.cjs](export.cjs) | 替换 lastTap 门限、固定方向和单一 tap 驱动。导出器目前硬编码脚本与纹理清单，新模块和图层必须进入离线包并重算 CSP 摘要。避免重复全局名 |
| P1 | [rig/atlas.png](atlas.png)、[rig/hair.png](hair.png)、[rig/mesh.js](mesh.js) | 先保留原头脸比例，制作干净脸底和左右独立眼白、虹膜高光、上下睑、睫毛、眉、嘴型、前刘海遮挡层。拆肩、袖、前臂、手、耳坠，补全袖子移开后露出的衣裙。护角时手在脸前、贴脸时手指能被发丝遮住。保留原角和花饰位置 |
| P1 | [rig/rig.js](rig.js) | 左右翼根和翼尖独立权重，尾部六关节增加收回与放松目标，头发随头部与身体分别滞后。拆图前只做小幅偏头和局部回弹，不拉伸同一张身体图伪造抱臂 |
| P2 | [src/shared/dragon/engine.ts](../src/shared/dragon/engine.ts)、[desktop/renderer.js](../desktop/renderer.js)、[src/content-script/dragon.ts](../src/content-script/dragon.ts) | 将已验证模块移入共享目录，统一桌面和网页输入。保留原先分时段、提醒、菜单、尺寸、全屏与跨屏接口。WebM 兼容路径把语义动作映射到现有片段，禁止失去捕获自动算一次点击 |
| P2 | [desktop/main.cjs](../desktop/main.cjs)、[src/manifest.ts](../src/manifest.ts)、构建配置 | 限制穿透控制到对应桌宠窗口。验证扩展可读取新增资源、页面缩放和切标签清理。按可用性选择一个渲染器，禁止隐藏标签持续跑完整物理和绘制 |

### 验收与停止条件

1. **先验手感。** 左右脸、发顶、两角、翼、尾的短点，两层叠加处和透明空隙做定点回放。5 次快速点击都留下反应记录，主动作不从头跳五次。首个肉眼可辨的反馈目标为输入后两个显示帧内；按下到第一帧与松开到第一帧分别测量，报告 P50、P95 与掉帧，隐藏页单列。
2. **再验意图。** 慢速往返能延长摸头，快速路过、静止抖动、按住搬动不误摸。先点击后拖走、飞行中抓住、拖动后静止释放、切屏取消、右键、关闭全屏、后台恢复都不能补戳或留下假表情。换屏和 DPI 后重测位置。
3. **再验美术。** 录下第一次戳、连戳、收势、摸头及被打断的同一套轨迹。检查 120、180、320 px 模型，浅底、深底、棋盘格，慢放检查半闭眼、睫毛、发丝、袖口和翼尖。用 250 帧采样检查画布触边与空帧，对贴住身体的杂色仍需人工放大复查。
4. **最后验生产环境。** 桌面和浏览器分别在实际可见状态下测 60 Hz，具备条件再测 120/144 Hz。关闭 WebGL、切换仅网页、双屏全屏、恢复桌面、计时和提醒、断开扩展后重连都要可用。目标为交互不降低原有稳定性，不承诺未测的帧率。
5. **审美放行。** 先看无气泡、无爱心、无音效的样片，能否一眼判断「被碰哪边」「是享受还是躲开」「已经平静还是还在偷看」。任一项不清楚就先调动作和关键姿态，暂不扩展换装、配音或更多表情。
