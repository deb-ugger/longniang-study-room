const { app, BrowserWindow, ipcMain, screen } = require("electron")
const fs = require("node:fs")
const path = require("node:path")
const readline = require("node:readline")
const net = require("node:net")

const data = path.join(__dirname, "../dist_study_data")
const settings = path.join(data, "desktop-pet.json")
function fail(error) {
    fs.appendFileSync(path.join(data,"pet-errors.log"), new Date().toISOString() + " " + String(error.stack ?? error) + "\n")
    app.exit(1)
}
process.on("uncaughtException", fail)
process.on("unhandledRejection", fail)
app.setPath("userData", path.join(data, "electron"))
app.setName("龙娘自习室")
app.setAppUserModelId("Longniang.StudyRoom")
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required")
app.commandLine.appendSwitch("force-device-scale-factor", "1")
const sizes = [120, 150, 180, 225, 270, 320]
let studio
let win
let ready = false
let visible = false
let fullscreen = []
let clipped = false
let layerTimer
let suppressed = true

// The native TOPMOST bit can disappear without a visibility change. Only
// request a check after applying the current monitor mask to the pet.
function checkPetLayer() {
    if (process.platform !== "win32" || !ready || !visible || suppressed ||
        win.isDestroyed() || !win.isVisible() || win.isMinimized()) return
    const hwnd = win.getNativeWindowHandle().readUInt32LE(0)
    report(JSON.stringify(["petLayer", { hwnd, fullscreen }]))
}

function syncVisibility() {
    const box = win.getBounds()
    const intersects = fullscreen.some(([l,t,r,b]) =>
        box.x < r && box.x + box.width > l && box.y < b && box.y + box.height > t)
    const regions = []
    if (intersects) {
        for (const {bounds: screenBox} of screen.getAllDisplays()) {
            if (fullscreen.some(([x,y]) => x === screenBox.x && y === screenBox.y)) continue
            const x = Math.max(screenBox.x, box.x)
            const y = Math.max(screenBox.y, box.y)
            const width = Math.min(screenBox.x+screenBox.width,box.x+box.width)-x
            const height = Math.min(screenBox.y+screenBox.height,box.y+box.height)-y
            if (width>0 && height>0) regions.push({x:x-box.x,y:y-box.y,width,height})
        }
    }
    suppressed = !visible || (intersects && !regions.length)
    if (suppressed) {
        if (win.isVisible()) win.hide()
        studio.menu(null)
        return
    }
    // A pet straddling two screens stays visible on the non-fullscreen side.
    if (process.platform === "win32" && (intersects || clipped)) {
        win.setShape(regions)
        clipped = intersects
    }
    if (ready && !win.isVisible()) {
        win.showInactive()
        win.webContents.invalidate()
        checkPetLayer()
    }
}
let mood = "rest"
let size = 180
let position
let saveTimer
let channel

function send(command, value) {
    if (ready) win.webContents.send("pet", command, value)
}

function report(command) {
    if (channel?.writable) channel.write(command + "\n")
}

function areas() {
    const result = []
    for (const display of screen.getAllDisplays().sort((a,b) => a.workArea.x-b.workArea.x)) {
        const box = display.workArea
        const previous = result.find(other => other.y === box.y && other.height === box.height &&
            other.x + other.width === box.x)
        if (previous) previous.width += box.width
        else result.push({ ...box })
    }
    return result
}

function reportLayout() {
    report(JSON.stringify(["layoutInfo", {screens: screen.getAllDisplays().map(d=>d.workArea),position}]))
}

function configure() {
    reportLayout()
    send("layout", { areas: areas(), size, position, visible, mood })
}

function save() {
    if (!position) return
    reportLayout()
    const temp = settings + ".tmp"
    fs.writeFileSync(temp, JSON.stringify({size, x: position.x-Math.ceil(size/8), y: position.y-64}))
    fs.renameSync(temp, settings)
}

app.whenReady().then(() => {
    const primary = screen.getPrimaryDisplay().workArea
    let saved = {}
    try { saved = JSON.parse(fs.readFileSync(settings, "utf8")) } catch {}
    if (sizes.includes(saved.size)) size = saved.size
    const pad = Math.ceil(size/8)
    position = {
        x: Number.isFinite(saved.x) ? saved.x + pad : primary.x+primary.width-size-pad-24,
        y: Number.isFinite(saved.y) ? saved.y + 64 : primary.y+primary.height-size,
    }
    win = new BrowserWindow({
        icon: path.join(__dirname, "longniang.ico"),
        width: size+2*pad, height: size+80, show: false, transparent: true,
        frame: false, hasShadow: false, resizable: false, skipTaskbar: true,
        alwaysOnTop: true, backgroundColor: "#00000000", thickFrame: false,
        webPreferences: {
            preload: path.join(__dirname, "preload.cjs"),
            contextIsolation: true, nodeIntegration: false, sandbox: true,
            backgroundThrottling: false,
        },
    })
    win.webContents.setWindowOpenHandler(() => ({action: "deny"}))
    win.webContents.on("will-navigate", e => e.preventDefault())
    win.webContents.on("render-process-gone", (_, info) => fail(info.reason))
    ipcMain.on("ready", event => {
        if (event.sender !== win.webContents) return
        ready = true
        configure()
        report("ready")
        studio.connectedToMonitor()
    })
    studio = require("./studio.cjs")({report, send, getSize: () => size, fail})
    ipcMain.on("menu", (event, groups, point) => {
        if (event.sender === win.webContents) studio.menu(groups,point)
    })
    ipcMain.on("move", (_, x, y, width, settled) => {
        if (![x, y].every(Number.isFinite) || !sizes.includes(width)) return
        const padding = Math.max(Math.ceil(width/8), Math.ceil((300-width)/2))
        position = { x: Math.round(x), y: Math.round(y) }
        win.setBounds({ x: position.x-padding, y: position.y-94,
            width: width+2*padding, height: width+94 })
        syncVisibility()
        if (settled) {
            clearTimeout(saveTimer)
            saveTimer = setTimeout(save, 200)
        }
    })
    for (const event of ["display-added", "display-removed", "display-metrics-changed"]) {
        screen.on(event, configure)
    }
    channel = net.createConnection({host: "127.0.0.1", port: Number(process.env.DRAGON_PORT)})
    channel.write(process.env.DRAGON_TOKEN + "\n")
    delete process.env.DRAGON_TOKEN
    channel.on("error", () => app.quit())
    const input = readline.createInterface({input: channel})
    input.on("line", line => {
        const [command, value] = JSON.parse(line)
        if (command === "exit") return app.quit()
        if (command === "fullscreen") {
            fullscreen = value
            syncVisibility()
            return
        }
        if (command === "size" && sizes.includes(value)) size = value
        if (command === "window" && value === "menu") return send("menu")
        if (command === "remind" && visible) send("remind", value)
        if (command === "remind" && fullscreen.length) {
            const panel = BrowserWindow.getAllWindows().find(w=>w.getTitle()==="龙娘自习室")
            if (!panel || panel.isMinimized()) return
            const box = panel.getBounds()
            if (fullscreen.some(([l,t,r,b])=>box.x<r && box.x+box.width>l && box.y<b && box.y+box.height>t)) return
        }
        if (!["show","say","mood","react","size","move","display"].includes(command)) return studio.handle(command,value)
        if (command === "show") {
            visible = value
            if (!visible) win.hide()
            configure()
        } else {
            if (command === "mood") mood = value
            send(command, value)
        }
    })
    input.on("close", () => app.quit())
    if (process.platform === "win32") {
        layerTimer = setInterval(() => {
            if (!ready || !visible || suppressed || win.isDestroyed() || win.isMinimized()) return
            if (win.isVisible()) checkPetLayer()
            else syncVisibility()
        }, 1000)
    }
    win.loadFile(path.join(__dirname, "pet.html")).catch(fail)
})
app.on("before-quit", () => {
    clearInterval(layerTimer)
    studio?.shutdown()
    clearTimeout(saveTimer)
    if (ready) save()
})
app.on("window-all-closed", () => app.quit())
