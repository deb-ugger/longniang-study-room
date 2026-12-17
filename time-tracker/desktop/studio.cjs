const { app, BrowserWindow, clipboard, ipcMain, dialog, screen, shell } = require("electron")
const path = require("node:path")
const {spawn} = require("node:child_process")
const fs = require("node:fs")

const preferences = {
    preload: path.join(__dirname, "studio-preload.cjs"),
    contextIsolation: true, nodeIntegration: false, sandbox: true,
}
const extensions = path.join(__dirname, "../dist_prod")
const channels = ["options", "export", "allow", "autostart", "dnd", "petHidden", "enable", "mode", "days", "classify", "studying", "browsers", "size", "display", "focus.start", "focus.pause", "focus.resume", "focus.stop", "focus.skip"]

function createStudio({report, send, getSize, fail}) {
    let exiting = false
    let latest
    const icons = new Map()
    async function updateIcons(entries) {
        const changes = {}
        for (const {source,host,icon} of entries) {
            const key = source + "/" + host
            if (icon.startsWith("data:image/png;base64,")) {
                changes[key] = icon
            } else if (source === "应用") {
                if (!path.isAbsolute(icon) || !icon.toLowerCase().endsWith(".exe")) continue
                try {
                    const image = await app.getFileIcon(icon, {size:"normal"})
                    if (!image.isEmpty()) changes[key] = image.toDataURL()
                } catch { continue }
            }
            if (changes[key]) icons.set(key,changes[key])
        }
        if (active && !panel.isDestroyed()) panel.webContents.send("studio","icons",changes)
    }
    let popup
    let menuArea
    let hitRegions = []
    let reminder
    let panel
    let parentBounds
    function centerReminder() {
        if (!panel.isMinimized()) parentBounds = panel.getBounds()
        if (!reminder || reminder.isDestroyed()) return
        const box = parentBounds || panel.getNormalBounds()
        const [width,height] = reminder.getSize()
        const area = screen.getDisplayMatching(box).workArea
        const x = Math.round(box.x + (box.width-width)/2)
        const y = Math.round(box.y + (box.height-height)/2)
        reminder.setPosition(Math.max(area.x,Math.min(x,area.x+area.width-width)),
                             Math.max(area.y,Math.min(y,area.y+area.height-height)))
    }
    function make(file, options) {
        const w = new BrowserWindow({icon:path.join(__dirname,"longniang.ico"),frame:false,show:false, webPreferences:preferences, ...options})
        w.webContents.setWindowOpenHandler(() => ({action:"deny"}))
        w.webContents.on("will-navigate", e => e.preventDefault())
        w.webContents.on("render-process-gone", (_, info) => {
            if (!exiting && info.reason !== "clean-exit") fail(info.reason)
        })
        w.loadFile(path.join(__dirname, file+".html")).catch(fail)
        return w
    }

    // A hidden window may still report isMinimized() on Windows.
    let hidden = false
    let active = false
    let connected = false
    let loaded = false
    const command = (key, value) => report(JSON.stringify([key, value]))
    function syncPanel(force = false) {
        if (exiting || panel.isDestroyed()) return
        const show = loaded && !hidden && panel.isVisible() && !panel.isMinimized()
        if (!force && active === show) return
        active = show
        if (connected) command("panelVisible", active)
        if (!loaded) return
        panel.webContents.send("studio","panelVisible",active)
        if (active) {
            if (latest) panel.webContents.send("studio","stats",latest)
            panel.webContents.send("studio","icons",Object.fromEntries(icons))
        }
    }
    function connectedToMonitor() {
        connected = true
        tray.reportStartup()
        syncPanel(true)
    }
    let choosing = false
    async function chooseFolder() {
        if (choosing) return
        choosing = true
        try {
            const result = await dialog.showOpenDialog(panel, {
                title:"选择 Obsidian 导出目录", properties:["openDirectory","createDirectory"],
            })
            if (!result.canceled && result.filePaths.length && !panel.isDestroyed()) {
                panel.webContents.send("studio","folderSelected",result.filePaths[0])
            }
        } catch {
            if (!panel.isDestroyed()) panel.webContents.send("studio","error","无法打开目录选择窗口")
        } finally {
            choosing = false
        }
    }
    function hidePanel() {
        hidden = true
        panel.flashFrame(false)
        panel.hide()
        panel.setSkipTaskbar(true)
    }

    function restoreTaskbar() {
        if (!hidden) return
        hidden = false
        panel.setSkipTaskbar(false)
    }

    function open() {
        restoreTaskbar()
        if (panel.isMinimized()) panel.restore()
        panel.show()
        panel.focus()
    }

    function launchBrowser(browser) {
        const edge = browser === "Edge"
        const exe = edge ? "Microsoft/Edge/Application/msedge.exe" : "Google/Chrome/Application/chrome.exe"
        const address = edge ? "edge://extensions/" : "chrome://extensions/"
        const roots = [process.env.ProgramFiles,process.env["ProgramFiles(x86)"],process.env.LOCALAPPDATA]
        const binary = roots.filter(Boolean).map(root=>path.join(root,exe)).find(f=>fs.existsSync(f))
        if (binary) spawn(binary,[address],{detached:true,stdio:"ignore"}).on("error",()=>clipboard.writeText(address)).unref()
        else clipboard.writeText(address)
    }

    let sequence = 0
    let pendingMenu
    let poll
    let menuReady = false
    function dismissMenu() {
        sequence++
        pendingMenu = undefined
        clearInterval(poll)
        if (popup?.isVisible()) {
            popup.hide()
            popup.webContents.send("studio","hideMenu")
        }
    }

    function prepareMenu() {
        menuReady = false
        const w = popup = make("menu",{width:204,height:351,resizable:false,transparent:true,
            skipTaskbar:true,alwaysOnTop:true,hasShadow:false,thickFrame:false})
        w.on("blur",dismissMenu)
        w.once("closed",()=>{
            clearInterval(poll)
            popup = undefined
            menuReady = false
        })
        w.webContents.once("did-finish-load",()=>{
            menuReady = true
            if (pendingMenu) w.webContents.send("studio","menu",pendingMenu)
        })
    }

    function menu(groups, point) {
        if (!groups) return dismissMenu()
        if (!popup) prepareMenu()
        clearInterval(poll)
        hitRegions = []
        const cursor = point ?? screen.getCursorScreenPoint()
        const area = menuArea = screen.getDisplayNearestPoint(cursor).workArea
        pendingMenu = {
            id:++sequence, groups, size:getSize(),
            view:{x:cursor.x-area.x,y:cursor.y-area.y,width:area.width,height:area.height},
            displays:screen.getAllDisplays().map((d,i)=>({
                title:"屏幕 "+(i+1)+(d.id===screen.getPrimaryDisplay().id?" · 主屏":""), area:d.workArea,
            })),
        }
        if (menuReady) popup.webContents.send("studio","menu",pendingMenu)
        // A flyout changes the window bounds. Use screen-space hit regions
        // to distinguish an actual departure from synthetic mouseleave events.
        let entered = false
        let previous = cursor
        poll = setInterval(()=>{
            if (!popup?.isVisible() || !hitRegions.length) return
            const p = screen.getCursorScreenPoint()
            if (p.x===previous.x && p.y===previous.y) return
            previous = p
            if (hitRegions.some(r=>p.x>=r.x && p.x<r.x+r.width && p.y>=r.y && p.y<r.y+r.height)) {
                entered = true
            } else if (entered) dismissMenu()
        },16)
    }

    function handle(command,value) {
        if (command==="pulse") return tray.pulse(value)
        if (command==="autostart") return tray.autostart(value)
        if (command==="window") {
            if (value==="hide") return hidePanel()
            if (value==="minimize") {
                if (hidden) {
                    restoreTaskbar()
                    panel.showInactive()
                }
                return panel.minimize()
            }
            open()
            if (value==="maximize") return panel.maximize()
            if (value==="restore") return panel.unmaximize()
            panel.webContents.send("studio","window",value)
            return
        }
        if (command==="copy") return clipboard.writeText(extensions)
        if (command==="folder") return void shell.openPath(extensions)
        if (command==="browser") return launchBrowser(value)
        if (command==="chime") {
            shell.beep()
            if (!hidden) {
                panel.flashFrame(true)
                panel.once("focus",()=>panel.flashFrame(false))
            }
        }
        if (["search","filter","expand","chime","error","notice"].includes(command)) {
            panel.webContents.send("studio",command,value)
            return
        }
        if (command==="icons") return void updateIcons(value)
        if (command==="stats") {
            latest = value
            if (active && !panel.isDestroyed()) panel.webContents.send("studio","stats",value)
        } else if (command==="remind") {
            if (reminder && !reminder.isDestroyed()) reminder.close()
            const w = reminder = make("reminder",{width:376,height:195,
                parent:panel.isVisible() && !panel.isMinimized() ? panel : undefined,
                alwaysOnTop:true,skipTaskbar:true,resizable:false,transparent:true})
            w.once("ready-to-show",()=>{
                if (w.isDestroyed()) return
                centerReminder()
                w.webContents.send("studio","minutes",value)
                w.showInactive()
                shell.beep()
            })
        } else if (command==="dismiss") {
            if (reminder && !reminder.isDestroyed()) reminder.close()
        }
    }

    ipcMain.on("ui",(event,command,value)=>{
        const origin = BrowserWindow.fromWebContents(event.sender)
        if (!origin || ![panel,reminder,popup].includes(origin)) return
        if (origin===popup && command==="menuBounds") {
            if (value.id!==sequence || !pendingMenu) return
            const {x,y,width,height}=value
            if (![x,y,width,height].every(Number.isFinite)) return
            origin.setBounds({x:Math.round(menuArea.x+x-10),y:Math.round(menuArea.y+y-10),
                width:Math.ceil(width+20),height:Math.ceil(height+20)})
            const bounds = origin.getBounds()
            const shape = value.regions.map(r=>({
                x:Math.round(r.x)+10, y:Math.round(r.y)+10,
                width:Math.ceil(r.width), height:Math.ceil(r.height),
            }))
            hitRegions = shape.map(r=>({...r,x:r.x+bounds.x,y:r.y+bounds.y}))
            if (process.platform === "win32") origin.setShape(shape)
            if (!origin.isVisible()) origin.show()
            return
        }
        if (origin===panel && command==="chooseFolder") return void chooseFolder()
        if (channels.includes(command)) report(JSON.stringify([command,value]))
        if (command==="open") open()
        if (command==="exit") {
            if (origin===popup) dismissMenu()
            handle("window","confirmExit")
            return
        }
        if (command==="confirmedExit" && origin===panel) return report("exit")
        if (origin===panel) {
            if (command==="hide" || command==="minimize") return handle("window", command)
            if (command==="maximize") panel.isMaximized()?panel.unmaximize():panel.maximize()
            if (command==="folder") void shell.openPath(extensions)
            if (command==="copy") clipboard.writeText(extensions)
            if (command==="browser") launchBrowser(value)
        } else {
            if (command==="react") send("react",value)
            if (origin===popup) dismissMenu()
            else origin.close()
        }
    })
    const area = screen.getPrimaryDisplay().workArea
    const scale = Math.min(1.4,Math.max(area.width >= 1920 ? 1.2 : 1, screen.getPrimaryDisplay().scaleFactor || 1))
    panel = make("studio",{
        width:Math.min(area.width,Math.round(1060*scale)),height:Math.min(area.height,Math.round(790*scale)),
        minWidth:820,minHeight:610,backgroundColor:"#faf7ff",title:"龙娘自习室",
    })
    const tray = require("./tray.cjs")({
        open, command, exit:()=>handle("window","confirmExit"), notice:text=>handle("notice", text),
    })
    for (const name of ["show","hide","restore","minimize"]) {
        panel.on(name,()=>syncPanel())
    }
    panel.webContents.setZoomFactor(scale)
    centerReminder()
    for(const event of ["move","resize","restore"]) panel.on(event,centerReminder)
    panel.on("close", event => {
        if (exiting) return
        event.preventDefault()
        hidePanel()
    })
    panel.on("resize",()=>panel.webContents.setZoomFactor(Math.min(scale,panel.getContentSize()[0]/820,panel.getContentSize()[1]/610)))
    panel.webContents.on("did-finish-load",()=>{
        loaded = true
        syncPanel(true)
    })
    panel.once("ready-to-show",()=>{
        if (process.env.DRAGON_QUIET_START) hidePanel()
        else open()
    })
    prepareMenu()
    function shutdown() {
        exiting = true
        clearInterval(poll)
        tray.destroy()
    }
    return {menu, handle, shutdown, connectedToMonitor}
}
module.exports = createStudio
