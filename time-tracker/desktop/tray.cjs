const { app, BrowserWindow, ipcMain, Menu, screen, Tray } = require("electron")
const path = require("node:path")

function duration(seconds) {
    const total = Math.max(0, Math.floor(Number(seconds) || 0))
    const hours = Math.floor(total / 3600)
    const mm = String(Math.floor(total / 60) % 60).padStart(2, "0")
    const ss = String(total % 60).padStart(2, "0")
    return (hours ? hours + ":" : "") + mm + ":" + ss
}

function lines(state) {
    if (!state) return ["正在连接自习室"]
    const { study, focus, enabled } = state
    const result = ["今日学习  " + duration(study)]
    if (!enabled) result.push("监督已暂停")
    if (focus && focus.phase !== "idle") {
        const mode = focus.phase === "break" ? "休息" : focus.method === "pomodoro" ? "番茄钟" : "专注"
        result.push(mode + (focus.paused ? "（已暂停）" : "") + "  " + duration(focus.remaining))
    }
    return result
}

function createTray({ open, exit, command, notice }) {
    const icon = new Tray(path.join(__dirname, "longniang.ico"))
    const launcher = process.env.DRAGON_LAUNCHER
    const login = launcher && {
        path: launcher,
        args: ['"' + path.resolve(__dirname, "../control.py") + '"', "launch-hidden"],
    }
    let state
    let tooltip
    function pulse(next) {
        state = next
        const text = ["龙娘自习室", ...lines(state)].join("\n")
        if (text !== tooltip) icon.setToolTip(tooltip = text)
    }
    function startupEnabled() {
        return !!login && app.getLoginItemSettings(login).openAtLogin
    }
    function reportStartup() {
        command("autostartInfo", startupEnabled())
    }
    function autostart(enabled) {
        if (login && typeof enabled === "boolean") {
            app.setLoginItemSettings({ ...login, name:"Longniang.StudyRoom", openAtLogin:enabled })
        }
        const active = startupEnabled()
        command("autostartInfo", active)
        if (active !== enabled) notice("未能更改开机自启，请检查 Windows 启动应用设置。")
    }
    function menu() {
        const items = [
            { label:"打开自习室", click:open },
            ...lines(state).map(label => ({ label, enabled:false })),
            { type:"separator" },
        ]
        if (state) {
            const { enabled, focus, web, petHidden, dnd } = state
            items.push(
                !focus || focus.phase === "idle"
                    ? { label:"开始番茄钟（25 分钟）", click:()=>command("focus.start", {method:"pomodoro",minutes:25,rest:5,rounds:4}) }
                    : { label:focus.paused ? "继续计时" : "暂停计时", click:()=>command(focus.paused ? "focus.resume" : "focus.pause", null) },
                { label:enabled ? "暂停监督" : "恢复监督", click:()=>command("enable", !enabled) },
                { label:"勿扰模式", type:"checkbox", checked:!!dnd, click:()=>command("dnd", !dnd) },
                { type:"separator" },
                { label:petHidden ? "显示桌宠" : "隐藏桌宠", click:()=>command("petHidden", !petHidden) },
                { label:web ? "切换到常驻桌面" : "切换到仅网页", click:()=>command("mode", web ? "desktop" : "web") },
            )
        }
        items.push(
            { label:"开机自启", type:"checkbox", enabled:!!login, checked:startupEnabled(), click:item=>autostart(item.checked) },
            { type:"separator" },
            { label:"退出自习室", click:exit },
        )
        return items
    }
    let popup, release, generation = 0
    let items = []
    function dismiss() {
        generation++
        items = []
        popup?.hide()
        clearTimeout(release)
        release = setTimeout(() => popup?.destroy(), 30000)
    }
    function choose(event, token, index) {
        if (!popup?.isVisible() || event.sender !== popup.webContents || token !== generation) return
        const item = items[index]
        if (index !== -1 && (!Number.isInteger(index) || !item?.click || item.enabled === false)) return
        dismiss()
        item?.click({checked: !item.checked})
    }
    ipcMain.on("ui", choose)
    async function showMenu() {
        clearTimeout(release)
        const token = ++generation
        const point = screen.getCursorScreenPoint()
        // A tray click may be inside the taskbar, outside the work area.
        const area = screen.getDisplayNearestPoint(point).bounds
        items = menu()
        if (!popup) {
            const w = popup = new BrowserWindow({
                show:false, frame:false, transparent:true, skipTaskbar:true,
                alwaysOnTop:true, resizable:false, thickFrame:false, hasShadow:false,
                webPreferences:{preload:path.join(__dirname,"studio-preload.cjs"),
                    contextIsolation:true, nodeIntegration:false, sandbox:true}
            })
            w.on("blur", dismiss)
            w.on("closed", () => { if (popup === w) popup = undefined })
            w.webContents.setWindowOpenHandler(() => ({action:"deny"}))
            w.webContents.on("will-navigate", e => e.preventDefault())
            await w.loadFile(path.join(__dirname,"tray.html"))
        }
        if (!popup || generation !== token) return
        const width = Math.min(194,area.width)
        const height = Math.min(area.height,16+items.reduce((h,i) =>
            h+(i.type==="separator"?10:i.click?31:32),0))
        const right = area.x + area.width
        const bottom = area.y + area.height
        const x = point.x + width <= right ? point.x : Math.max(area.x, point.x - width)
        const y = point.y - height >= area.y ? point.y - height : Math.min(point.y, bottom - height)
        popup.setBounds({x:Math.round(x),y:Math.round(y),width,height})
        popup.webContents.send("studio","tray",{token,items:items.map(({click,...item})=>({...item,action:!!click}))})
        popup.show()
        popup.focus()
    }
    pulse(null)
    icon.on("click", open)
    icon.on("right-click", () => {
        if (popup?.webContents.isLoadingMainFrame()) return
        showMenu().catch(() => {
            popup?.destroy()
            if (!icon.isDestroyed()) icon.popUpContextMenu(Menu.buildFromTemplate(menu()))
        })
    })
    return { pulse, autostart, reportStartup, destroy() {
        ipcMain.removeListener("ui",choose)
        generation++
        popup?.destroy()
        clearTimeout(release)
        if (!icon.isDestroyed()) icon.destroy()
    } }
}

module.exports = createTray
