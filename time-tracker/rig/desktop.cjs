const { app, BrowserWindow, ipcMain, screen } = require("electron")
const path = require("node:path")

app.setPath("userData", path.join(app.getPath("temp"), "LongniangRigPreview"))
// Use physical pixels across monitors. Fractional DIP round trips otherwise
// accumulate window height during repeated position changes on Windows.
app.commandLine.appendSwitch("force-device-scale-factor", "1")
const width = 500, height = 410
const footPad = 37
let win, drag, flight, lastPoint
const pose = (fields = {}) => win.webContents.send("rig:pose",
    { drag:false, fly:false, vx:0, vy:0, land:false, ...fields })
function contact(kind, point = drag.target) {
    const { part, side } = drag.target
    win.webContents.send("rig:pose", { kind, x:point.x, y:point.y, part, side })
}
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
function move(x, y) {
    x = Math.round(x)
    y = Math.round(y)
    if (lastPoint?.x !== x || lastPoint?.y !== y) {
        win.setBounds({ x, y, width, height }, false)
        lastPoint = { x, y }
    }
}
function stop() {
    clearInterval(flight)
    flight = undefined
}
function glide(vx, vy) {
    const start = performance.now()
    const { x, y } = win.getBounds()
    // Pick the landing monitor from the projected travel, including a second screen.
    const a = screen.getDisplayNearestPoint({
        x:Math.round(x + width / 2 + vx * .46), y:Math.round(y + height / 2 + vy * .1)
    }).workArea
    const destX = clamp(x + vx * .46, a.x, a.x + a.width - width)
    const destY = a.y + a.height - height + footPad
    const lift = Math.min(Math.max(0, y - a.y), clamp(-vy * .18, 42, 310))
    const duration = clamp(1.4 + (Math.abs(destY - y) + lift) / 440, 1.65, 4.3)
    function tick() {
        const t = Math.min(1, (performance.now() - start) / (duration * 1000))
        const s = t * t * (3 - 2 * t)
        const dx = (destX - x) * (1 - (1 - t) ** 3)
        const dy = (destY - y) * s - 6.75 * lift * t * (1 - t) ** 2
        move(x + dx, y + dy)
        if (t >= 1) {
            stop()
            pose({ land:true })
            return
        }
        pose({ fly:true, vx:3 * (destX - x) * (1 - t) ** 2 / duration,
            vy:((destY - y) * 6 * t * (1 - t) - 6.75 * lift * (1 - t) * (1 - 3 * t)) / duration })
    }
    flight = setInterval(tick, 10)
    tick()
}
function sample() {
    const point = screen.getCursorScreenPoint()
    const dx = point.x - drag.origin.x, dy = point.y - drag.origin.y
    const now = performance.now()
    const trail = drag.trail
    const last = trail.at(-1)
    if (last.x === point.x && last.y === point.y) return
    trail.push({ ...point, time:now })
    while (trail.length > 2 && trail[1].time < now - 85) trail.shift()
    if (!drag.active && Math.hypot(dx, dy) < 5) return
    if (!drag.active) contact("cancel", {
        x:drag.target.x + dx * 500 / drag.box.width,
        y:drag.target.y + dy * 410 / drag.box.height,
    })
    drag.active = true
    move(drag.box.x + dx, drag.box.y + dy)
    const dt = Math.max(16, now - trail[0].time) / 1000
    drag.vx = clamp((point.x - trail[0].x) / dt, -2600, 2600)
    drag.vy = clamp((point.y - trail[0].y) / dt, -2600, 2600)
    pose({ drag:true, vx:drag.vx, vy:drag.vy })
}
app.whenReady().then(() => {
    const area = screen.getPrimaryDisplay().workArea
    win = new BrowserWindow({
        title:"龙娘动作预览", icon:path.join(__dirname, "../desktop/longniang.ico"),
        width, height, x:area.x + area.width - width, y:area.y + area.height - height + footPad,
        frame:false, transparent:true, resizable:false, hasShadow:false,
        alwaysOnTop:true, thickFrame:false, show:false, backgroundColor:"#00000000",
        webPreferences:{ preload:path.join(__dirname, "preload.cjs"),
            sandbox:true, contextIsolation:true, nodeIntegration:false, backgroundThrottling:false }
    })
    win.webContents.setWindowOpenHandler(() => ({ action:"deny" }))
    win.webContents.on("will-navigate", e => e.preventDefault())
    win.once("ready-to-show", () => win.showInactive())
    win.on("closed", stop)
    ipcMain.on("rig:input", (event, op, point) => {
        if (win.isDestroyed() || event.sender !== win.webContents) return
        if (op === "exit") return app.quit()
        if (op === "pass" || op === "catch") {
            if (!drag) win.setIgnoreMouseEvents(op === "pass", { forward:true })
            return
        }
        if (op === "fly" && !drag) {
            stop()
            return glide(0, -1200)
        }
        if (op === "down" && point?.part && !drag) {
            stop()
            const origin = screen.getCursorScreenPoint()
            drag = { target:point, origin, box:win.getBounds(), trail:[{ ...origin, time:performance.now() }] }
            lastPoint = undefined
            pose()
            contact("down")
        } else if (drag && op === "move") {
            sample()
        } else if (drag && (op === "up" || op === "cancel")) {
            const stationary = performance.now() - drag.trail.at(-1).time > 90
            sample()
            const { active, vx, vy } = drag
            if (!active) contact(op === "up" ? "tap" : "cancel", point)
            drag = undefined
            if (!active) return
            if (op === "cancel") return pose()
            if (stationary || Math.hypot(vx, vy) < 450) return pose()
            glide(vx, vy)
        }
    })
    win.loadFile(path.join(__dirname, "index.html")).catch(err => {
        console.error(err)
        app.exit(1)
    })
})
app.on("window-all-closed", () => app.quit())
