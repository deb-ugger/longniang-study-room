import { hasPopupFocus } from "./popup-focus"
import siteHolder from "@service/site-service/holder"

const origin = "http://127.0.0.1:17849"
const agent = navigator as Navigator & { userAgentData?: {brands:{brand:string}[]} }
const browser = /Edg\//.test(navigator.userAgent) || agent.userAgentData?.brands.some(b=>b.brand==="Microsoft Edge")
    ? "Edge" : "Chrome"
let key = ""
let busy = false
let state: { enabled: boolean; web: boolean; browserOptions?: Record<string,boolean> } | null = null
const pages = new Map<number, { port: chrome.runtime.Port; windowId: number; playingAt: number }>()
const windowsById = new Map<number, chrome.windows.Window>()
const candidates = new Map<number, chrome.tabs.Tab>()
let dirty = true
let scheduled = false
let lastScan = 0
let lastState = 0

async function request(path: string, data?: object) {
    if (!key) {
        const config = await fetch(chrome.runtime.getURL("study-key.txt"))
        if (!config.ok) throw new Error("Missing local pairing")
        key = (await config.text()).trim()
    }
    const response = await fetch(origin + path, {
        method: data ? "POST" : "GET",
        headers: { "Content-Type": "application/json", "X-Study-Key": key },
        body: data ? JSON.stringify(data) : undefined,
        signal: AbortSignal.timeout(1600), redirect: "error", cache: "no-store",
    })
    if (!response.ok) {
        key = ""
        throw new Error("Study companion unavailable")
    }
    return response
}

async function page(tab?: chrome.tabs.Tab) {
    if (!tab?.url || tab.incognito || tab.discarded || !/^https?:\/\//i.test(tab.url)) return
    const url = new URL(tab.url)
    if (!/^[\w.:\[\]-]{1,255}$/.test(url.hostname) || await siteHolder.isWhitelist(url.host, url.href)) return
    const title = (tab.title ?? "").slice(0, 120).replace(/[\uD800-\uDBFF]$/, "")
    return { host: url.hostname, path: url.pathname.slice(0, 512), title }
}

// Only selected tabs and audible background tabs can contribute. A port cannot
// supply its own URL or change the browser's foreground selection.
async function scan() {
    dirty = false
    const [windows, active, audible] = await Promise.all([
        chrome.windows.getAll({ windowTypes: ["normal", "popup"] }),
        chrome.tabs.query({ active: true }),
        chrome.tabs.query({ audible: true }),
    ])
    windowsById.clear()
    candidates.clear()
    for (const w of windows) if (w.id !== undefined) windowsById.set(w.id, w)
    for (const tab of [...audible, ...active]) {
        const w = windowsById.get(tab.windowId)
        if (tab.id === undefined || !w || w.incognito || tab.incognito || w.state === "minimized") continue
        candidates.set(tab.id, tab)
        const page = pages.get(tab.id)
        if (page) page.windowId = tab.windowId
    }
    lastScan = Date.now()
}

async function activity() {
    const focused = Array.from(windowsById.values()).find(w => w.focused && w.state !== "minimized")
    const tabs = Array.from(candidates.values())
    // Edge can expose its internal new tab alongside the active website.
    const selected = tabs.filter(t => t.active && (focused ? t.windowId === focused.id : hasPopupFocus(t.id)))
    const active = selected.find(t => /^https?:\/\//i.test(t.url ?? "")) ?? selected[0]
    const current = await page(active)
    const media = new Set<string>()
    for (const [id, tab] of candidates) {
        const heartbeat = pages.get(id)?.playingAt
        if (!tab.audible && !(tab.active && heartbeat && Date.now() - heartbeat < 5500)) continue
        const item = tab === active ? current : await page(tab)
        if (item) media.add(item.host)
        // Bound the payload even if every host is a full-length domain.
        if (media.size >= 100) break
    }
    return {
        host: "", path: "", title: "", ...current,
        excluded: !!focused?.incognito || (!!active && !current),
        media: Array.from(media, host => ({host})),
    }
}

function postState(id: number) {
    const page = pages.get(id)
    if (!page) return
    const fullscreen = windowsById.get(page.windowId)?.state === "fullscreen"
    try {
        page.port.postMessage(state && {...state, fullscreen, web: state.web && state.browserOptions?.[browser] !== false})
    } catch {
        pages.delete(id) // The document was unloaded while a request was pending.
    }
}

// Coalesce activation, navigation, and playback bursts. The regular one-second
// heartbeat still reports a live connection while monitoring is paused.
function schedule(rescan = true) {
    if (rescan) dirty = true
    if (scheduled) return
    scheduled = true
    setTimeout(() => {
        scheduled = false
        void sample()
    }, 120)
}

async function sample() {
    if (busy) return
    busy = true
    try {
        const changed = Date.now() - lastState >= 850
        if (changed) {
            lastState = Date.now()
            state = await (await request("/state")).json()
        }
        if (!state) return
        if (dirty || Date.now() - lastScan >= 30000) await scan()
        if (changed) pages.forEach((_, id) => postState(id))
        const payload = state.enabled ? await activity() : {host:"", path:"", title:"", excluded:true, media:[]}
        if (!dirty) await request("/activity", {browser, version:3, ...payload})
    } catch {
        state = null
        lastScan = 0
        pages.forEach((_, id) => postState(id))
    } finally {
        busy = false
        if (state && dirty) schedule()
    }
}

export function initStudy() {
    chrome.runtime.onConnect.addListener(port => {
        const tab = port.sender?.tab
        if (port.name !== "study-dragon" || tab?.id === undefined || tab.incognito || port.sender?.frameId !== 0) return
        const id = tab.id
        const connection = { port, windowId: tab.windowId, playingAt: 0 }
        pages.set(id, connection)
        port.onDisconnect.addListener(() => {
            void chrome.runtime.lastError
            if (pages.get(id) !== connection) return
            pages.delete(id)
            if (connection.playingAt) schedule(false)
        })
        port.onMessage.addListener(message => {
            if (pages.get(id) !== connection) return
            if (message?.command) {
                void request("/pet", message).then(() => {
                    lastState = 0
                    schedule(false)
                }).catch(()=>{})
                return
            }
            const wasPlaying = !!connection.playingAt
            connection.playingAt = message?.playing ? Date.now() : 0
            if (wasPlaying !== !!connection.playingAt) schedule(false)
        })
        postState(id)
        if (!candidates.has(id)) schedule()
    })
    chrome.tabs.onRemoved.addListener(id => {
        pages.delete(id)
        if (candidates.delete(id)) schedule()
    })
    chrome.tabs.onUpdated.addListener((id, changes, tab) => {
        if (changes.url && changes.status === "loading") {
            const page = pages.get(id)
            if (page) page.playingAt = 0
        }
        if (changes.audible !== undefined || ((tab.active || candidates.has(id)) &&
            (changes.url || changes.discarded !== undefined || changes.status === "complete"))) schedule()
        else {
            const old = candidates.get(id)
            if (old && changes.title !== undefined) old.title = changes.title
        }
    })
    chrome.tabs.onActivated.addListener(() => schedule())
    chrome.tabs.onReplaced.addListener(() => schedule())
    chrome.tabs.onAttached.addListener(() => schedule())
    chrome.windows.onFocusChanged.addListener(() => schedule())
    chrome.windows.onBoundsChanged.addListener(() => schedule())
    chrome.windows.onRemoved.addListener(() => schedule())
    chrome.runtime.onStartup.addListener(() => schedule())
    chrome.alarms.onAlarm.addListener(alarm => {
        if (alarm.name === "study-wake") schedule()
    })
    void chrome.alarms.create("study-wake", { periodInMinutes: .5 })
    setInterval(sample, 1000)
    void sample()
}
