// Bound to the popup document lifetime. Never add a second stream of time events.
const active = new Map<number, chrome.runtime.Port>()

export function hasPopupFocus(tabId?: number) {
    return tabId !== undefined && active.has(tabId)
}

export function initPopupFocus() {
    chrome.runtime.onConnect.addListener(port => {
        if (port.name !== "site-popup" || port.sender?.id !== chrome.runtime.id) return
        if (port.sender.url?.split(/[?#]/)[0] !== chrome.runtime.getURL("static/popup_skeleton.html")) return
        let closed = false
        let owner: number | undefined
        let page: chrome.runtime.Port | undefined
        port.onDisconnect.addListener(() => {
            void chrome.runtime.lastError
            closed = true
            if (owner !== undefined && active.get(owner) === port) active.delete(owner)
            page?.disconnect()
        })
        port.onMessage.addListener(async id => {
            if (!Number.isInteger(id) || owner !== undefined) return
            owner = id
            const tab = await chrome.tabs.get(id).catch(() => undefined)
            if (closed || !tab?.active || tab.incognito || !/^https?:\/\//i.test(tab.url ?? "")) return
            active.set(id, port)
            page = chrome.tabs.connect(id, { name: "active-site-popup", frameId: 0 })
            page.onDisconnect.addListener(() => {
                // A restricted page or a navigation can remove the content script.
                void chrome.runtime.lastError
                page = undefined
            })
        })
    })
}
