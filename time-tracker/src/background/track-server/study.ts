import { hasPopupFocus } from "./popup-focus"
import siteHolder from "@service/site-service/holder"

const origin = "http://127.0.0.1:17849"
const agent = navigator as Navigator & { userAgentData?: {brands:{brand:string}[]} }
const browser = /Edg\//.test(navigator.userAgent) || agent.userAgentData?.brands.some(b=>b.brand==="Microsoft Edge")
    ? "Edge" : "Chrome"
let key = ""
let busy = false
let state: { enabled: boolean; web: boolean; browserOptions?: Record<string,boolean> } | null = null
const players = new Map<number, number>()
const fullscreen = new Set<number>()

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
    if (!tab?.url || tab.incognito || !/^https?:\/\//i.test(tab.url)) return
    const url = new URL(tab.url)
    if (await siteHolder.isWhitelist(url.host, url.href)) return
    return { host: url.hostname, title: (tab.title ?? "").slice(0, 120) }
}

// One sample per browser, even if multiple windows and content scripts are active.
async function sample() {
    if (busy) return
    busy = true
    try {
        state = await (await request("/state")).json()
        const windows = await chrome.windows.getAll({populate: true, windowTypes: ["normal", "popup"]})
        fullscreen.clear()
        for (const w of windows) {
            if (w.state==="fullscreen" && w.id !== undefined) fullscreen.add(w.id)
        }
        if (!state?.enabled) return
        const open = windows.filter(w => !w.incognito && w.state !== "minimized")
        // Edge can expose its internal new tab alongside the active website.
        const focused = open.find(w => w.focused)
        const active = focused
            ? focused.tabs?.find(tab => tab.active && /^https?:\/\//i.test(tab.url ?? ""))
            : open.flatMap(w => w.tabs ?? []).find(tab => tab.active && hasPopupFocus(tab.id))
        const current = await page(active)
        const media = []
        for (const w of open) {
            for (const tab of w.tabs ?? []) {
                if (!tab.id || (!tab.active && !tab.audible)) continue
                const playing = Date.now() - (players.get(tab.id) ?? 0) < 4500
                if (!playing && !tab.audible) continue
                const item = tab.id === active?.id ? current : await page(tab)
                if (item) media.push(item)
            }
        }
        await request("/activity", {browser, host: "", title: "", ...current, media, version: 2})
    } catch {
        state = null
    } finally {
        busy = false
    }
}

export function initStudy() {
    chrome.runtime.onConnect.addListener(port => {
        const tab = port.sender?.tab
        if (port.name !== "study-dragon" || !tab?.id || tab.incognito) return
        const id = tab.id
        port.onDisconnect.addListener(() => {
            // Chromium closes a channel when the document enters BFCache.
            const error = chrome.runtime.lastError
            if (error?.message && !error.message.includes("back/forward cache")) {
                console.warn("Study page disconnected:", error.message)
            }
        })
        port.onMessage.addListener(message => {
            if (message?.command) {
                void request("/pet",message).then(sample).catch(()=>{})
                return
            }
            if (message?.playing) players.set(id, Date.now())
            else players.delete(id)
            port.postMessage(state && {...state,fullscreen:fullscreen.has(tab.windowId),web:state.web && state.browserOptions?.[browser] !== false})
        })
    })
    chrome.tabs.onRemoved.addListener(id => players.delete(id))
    chrome.tabs.onUpdated.addListener((id, changes) => {
        if (changes.url) players.delete(id)
    })
    chrome.tabs.onActivated.addListener(sample)
    chrome.windows.onFocusChanged.addListener(sample)
    chrome.runtime.onStartup.addListener(sample)
    chrome.alarms.onAlarm.addListener(alarm => {
        if (alarm.name === "study-wake") void sample()
    })
    void chrome.alarms.create("study-wake", { periodInMinutes: .5 })
    setInterval(sample, 1000)
    void sample()
}
