import { initDarkTheme } from "@pages/util/dark-mode"
import { FRAME_READY, isRequest, type FrameResponse } from "@popup/types"
import { injectSkeletonCss } from './style/skeleton'

function injectFrame() {
    const iframe = document.createElement('iframe')
    iframe.src = 'popup.html'
    iframe.style.display = 'block'
    iframe.style.visibility = 'hidden'
    document.body.append(iframe)

    window.onmessage = ({ data: evData, source }: MessageEvent) => {
        if (!isRequest(evData)) return
        const { stamp, data } = evData
        if (data !== FRAME_READY) return
        iframe.style.visibility = 'visible'
        source?.postMessage?.({ stamp } satisfies FrameResponse)
    }
}

/**
 * Skeleton screen of popup
 */
async function main() {
    // Only the toolbar popup can lend its focus to the underlying web page.
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true })
    const tab = tabs.find(item => !item.incognito && /^https?:\/\//i.test(item.url ?? ""))
    if (tab?.id) {
        const port = chrome.runtime.connect({ name: "site-popup" })
        port.onDisconnect.addListener(() => { void chrome.runtime.lastError })
        port.postMessage(tab.id)
        window.addEventListener("pagehide", () => port.disconnect(), { once: true })
    }

    // Calculate the latest mode
    initDarkTheme()
    await injectSkeletonCss()

    setTimeout(() => injectFrame())
}

main()
