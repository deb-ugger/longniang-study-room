import { createDragon, expressions, extras } from "../shared/dragon/engine"
import { mountMenu, modelSizes } from "../shared/dragon/menu"

export function initDragon() {
    const dragon = createDragon({
        source: key => chrome.runtime.getURL("static/images/" + key + ".webm"),
        areas: () => [{x:0, y:0, width:innerWidth, height:innerHeight}],
    })
    const menu = document.createElement("div")
    const root = menu.attachShadow({mode:"closed"})
    let escapeMenu: (() => void) | undefined
    let size = 180
    let displays: { title:string; area:unknown }[] = []
    let port: chrome.runtime.Port | undefined
    let reminded = false
    let lastEvent = ""
    let entered = false
    const closeMenu = () => {
        entered = false
        menu.remove()
        root.replaceChildren()
        escapeMenu = undefined
    }
    function resize() {
        closeMenu()
        dragon.resize(size)
        dragon.fit()
    }
    window.addEventListener("resize",resize)
    dragon.host.oncontextmenu = event => {
        if (!event.isTrusted) return
        event.preventDefault()
        event.stopPropagation()
        entered = false
        const scale = 1/devicePixelRatio
        menu.style.cssText = `all:initial;display:block!important;position:fixed!important;z-index:2147483647!important;transform-origin:top left;transform:scale(${scale});pointer-events:none`
        document.documentElement.append(menu)
        escapeMenu = mountMenu(root,{size,groups:{表情:expressions,新动作:extras},displays},
            chrome.runtime.getURL("static/images/120-01.webm"),(key,value)=>{
                closeMenu()
                if (key === "close") return
                if (key === "react") return dragon.react(String(value))
                if (key === "size") { size=Number(value); resize() }
                const command = key === "open" ? "window" : key === "exit" ? "quit" : key
                send(command,key==="open"?"open":value)
            },{
                x:event.clientX/scale,y:event.clientY/scale,
                width:innerWidth/scale,height:innerHeight/scale,
                place:box=>{
                    menu.style.left=box.x*scale+"px"
                    menu.style.top=box.y*scale+"px"
                    menu.style.width=box.width+"px"
                    menu.style.height=box.height+"px"
                },
            })
    }
    window.addEventListener("pointermove",e=>{
        if (!menu.isConnected) return
        if (e.composedPath().includes(menu)) entered = true
        else if (entered) closeMenu()
    },true)
    document.addEventListener("pointerleave",()=>{ if (entered) closeMenu() })
    window.addEventListener("blur",closeMenu)
    window.addEventListener("pointerdown",e=>{
        if(menu.isConnected && !e.composedPath().includes(menu)) closeMenu()
    },true)
    document.addEventListener("keydown",e=>{ if(e.key==="Escape") escapeMenu?.() })
    const hide = () => { closeMenu(); dragon.hide() }
    let blocker: HTMLDialogElement | undefined
    function send(command: string, value: unknown) {
        try { port?.postMessage({command, value}) } catch { reconnect() }
    }
    function focus(reason?: "focus" | "intervention") {
        if (blocker?.isConnected && blocker.open && blocker.dataset.reason === reason) return
        blocker?.close()
        blocker?.remove()
        blocker = undefined
        if (!reason) return
        const dialog = blocker = document.createElement("dialog")
        dialog.dataset.reason = reason
        dialog.style.cssText="position:fixed;inset:0;margin:auto;padding:26px;border:1px solid #e5d6fa;border-radius:24px;background:#fffaff;color:#493961;font:600 17px/1.8 'Microsoft YaHei UI',sans-serif;box-shadow:0 0 0 100vmax #35244988"
        dialog.textContent = reason === "focus" ? "专注时间到了，休息时再来吧。" : "在这里待了好一会儿啦，要回去学习吗？"
        function button(label: string, action: () => void) {
            const node = document.createElement("button")
            node.textContent = label
            node.style.cssText="display:inline-block;margin:15px 6px 0;padding:9px 18px;background:#7754b8;color:white;border:none;border-radius:22px;font:inherit;cursor:pointer"
            node.onclick = event => { if (event.isTrusted) action() }
            dialog.append(node)
        }
        dialog.append(document.createElement("br"))
        button("打开自习室", () => send("window","open"))
        if (reason === "intervention") button("再看 5 分钟", () => send("allow",300))
        dialog.oncancel = event => event.preventDefault()
        document.documentElement.append(dialog)
        dialog.showModal()
    }
    const media = new Set<HTMLMediaElement>()
    const observed = new WeakSet<Document>()
    let lastScan = -Infinity
    let reported: boolean | undefined
    let heartbeat = 0
    let retry = 0
    function reconnect() {
        disconnect()
        if (!document.hidden && chrome.runtime?.id) retry = window.setTimeout(update, 1000)
    }
    function disconnect() {
        const previous = port
        port = undefined
        window.clearInterval(heartbeat)
        window.clearTimeout(retry)
        heartbeat = 0
        previous?.disconnect()
        media.clear()
        lastScan = -Infinity
        reported = undefined
        hide()
        focus()
    }
    function update() {
        if (document.hidden || !chrome.runtime?.id) return disconnect()
        if (!heartbeat) heartbeat = window.setInterval(update, 2000)
        if (!port) {
            window.clearTimeout(retry)
            const connection = chrome.runtime.connect({name:"study-dragon"})
            port = connection
            connection.onDisconnect.addListener(()=>{
                void chrome.runtime.lastError
                if (port === connection) reconnect()
            })
            connection.onMessage.addListener(state=>{
                if (port !== connection) return
                const timer = state?.focus
                const matches = (site:string) => location.hostname === site || location.hostname.endsWith("."+site)
                const strict = timer?.phase === "focus" && !timer.paused && timer.sites?.some(matches)
                const intervention = state?.enabled && !(state.allowUntil * 1000 > Date.now())
                    && state.intervention?.some(matches)
                const reason = strict ? "focus" : intervention ? "intervention" : undefined
                focus(document.hidden ? undefined : reason)
                if (!state?.web || state.petHidden || document.hidden || reason || document.fullscreenElement || state.fullscreen) {
                    hide()
                    reminded=false
                    return
                }
                displays=state.displays ?? []
                if (modelSizes.includes(state.size)) size=state.size
                dragon.resize(size)
                dragon.show()
                dragon.setMood(state.mood ?? "idle")
                if (state.remind && !reminded) dragon.remind()
                reminded = state.remind
                for (const event of state.events ?? []) {
                    if (event.id <= lastEvent) continue
                    lastEvent = event.id
                    if (event.command==="say") dragon.say(event.value)
                    if (event.command==="react") dragon.react(event.value)
                    if (event.command==="move") dragon.move(event.value.x/devicePixelRatio,event.value.y/devicePixelRatio,true)
                }
            })
        }
        // A bounded fallback catches already-playing media, dynamic players,
        // and same-origin frames whose load event preceded content injection.
        if (performance.now() - lastScan > 10000) {
            lastScan = performance.now()
            media.clear()
            observe(document)
            for (const frame of document.querySelectorAll("iframe")) {
                if (frame.contentDocument) observe(frame.contentDocument)
            }
        }
        for (const element of media) {
            if (!element.isConnected || element.paused || element.ended ||
                (element.ownerDocument !== document && !element.ownerDocument.defaultView?.frameElement?.isConnected))
                media.delete(element)
        }
        reportPlayback(true)
    }

    function reportPlayback(heartbeat = false) {
        const playing = media.size > 0
        if (!port || (!heartbeat && playing === reported)) return
        reported = playing
        try { port.postMessage({playing}) } catch { reconnect() }
    }
    function playing(element: HTMLMediaElement) {
        return !element.paused && !element.ended && !element.seeking && element.readyState >= 2
    }
    function playback(event: Event) {
        if (!port || document.hidden) return
        const element = event.target as HTMLMediaElement
        if (element?.localName !== "video" && element?.localName !== "audio") return
        if (event.type !== "waiting" && playing(element)) media.add(element)
        else media.delete(element)
        reportPlayback()
    }
    function observe(doc: Document) {
        if (!observed.has(doc)) {
            observed.add(doc)
            for (const type of ["playing","pause","ended","emptied","waiting","seeking","seeked","timeupdate"])
                doc.addEventListener(type, playback, true)
        }
        for (const element of doc.querySelectorAll<HTMLMediaElement>("video, audio"))
            if (playing(element)) media.add(element)
    }
    document.addEventListener("load", event => {
        const node = event.target
        if (!document.hidden && node instanceof HTMLIFrameElement && node.contentDocument) {
            observe(node.contentDocument)
            reportPlayback()
        }
    }, true)
    // A page restored from BFCache retains its JavaScript but not its port.
    window.addEventListener("pagehide", disconnect)
    window.addEventListener("pageshow", event => {
        if (event.persisted) update()
    })
    document.addEventListener("fullscreenchange",()=>{
        if (document.fullscreenElement) hide()
        else update()
    })
    document.addEventListener("visibilitychange",update)
    window.addEventListener("focus",update)
    update()
}
