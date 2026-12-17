const { app, Menu, Tray } = require("electron")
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
        return Menu.buildFromTemplate(items)
    }
    pulse(null)
    icon.on("click", open)
    // Build on demand so the countdown is current without replacing an open native menu.
    icon.on("right-click", () => icon.popUpContextMenu(menu()))
    return { pulse, autostart, reportStartup, destroy() { if (!icon.isDestroyed()) icon.destroy() } }
}

module.exports = createTray
