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
                port?.postMessage({command,value:key==="open"?"open":value})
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
    function focus(active: boolean) {
        if (!active) {
            blocker?.close()
            blocker?.remove()
            blocker = undefined
            return
        }
        if (blocker?.isConnected) return
        blocker = document.createElement("dialog")
        blocker.style.cssText="position:fixed;inset:0;margin:auto;padding:26px;border:1px solid #e5d6fa;border-radius:24px;background:#fffaff;color:#493961;font:600 17px/1.8 'Microsoft YaHei UI',sans-serif;box-shadow:0 0 0 100vmax #35244988"
        blocker.textContent="专注时间到了，休息时再来吧。"
        const open=document.createElement("button")
        open.textContent="打开自习室"
        open.style.cssText="display:block;margin:15px auto 0;padding:9px 18px;background:#8863c4;color:white;border:none;border-radius:22px;font:inherit;cursor:pointer"
        open.onclick=()=>port?.postMessage({command:"window",value:"open"})
        blocker.append(open)
        blocker.oncancel=e=>e.preventDefault()
        document.documentElement.append(blocker)
        blocker.showModal()
    }
    function disconnect() {
        const previous = port
        port = undefined
        previous?.disconnect()
        hide()
        focus(false)
    }
    function update() {
        if (document.hidden || !chrome.runtime?.id) return disconnect()
        if (!port) {
            const connection = chrome.runtime.connect({name:"study-dragon"})
            port = connection
            connection.onDisconnect.addListener(()=>{
                void chrome.runtime.lastError
                if (port === connection) disconnect()
            })
            connection.onMessage.addListener(state=>{
                if (port !== connection) return
                const timer=state?.focus
                const restricted=timer?.phase==="focus" && !timer.paused && timer.sites.some((site:string)=>
                    location.hostname===site || location.hostname.endsWith("."+site))
                focus(!!restricted && !document.hidden)
                if (!state?.web || document.hidden || restricted || document.fullscreenElement || state.fullscreen) {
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
        const playing = Array.from(document.querySelectorAll("video, audio")).some(element =>
            element instanceof HTMLMediaElement && !element.paused && !element.ended && element.readyState >= 2)
        port.postMessage({playing})
    }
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
    window.setInterval(update,1000)
    update()
}
