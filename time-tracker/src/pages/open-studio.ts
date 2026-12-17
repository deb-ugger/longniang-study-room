import { ElMessage } from "element-plus"

let pending = false

export async function openStudio() {
    if (pending) return
    pending = true
    try {
        const config = await fetch(chrome.runtime.getURL("study-key.txt"), { cache: "no-store" })
        const key = (await config.text()).trim()
        if (!config.ok || !/^[a-f0-9]{64}$/.test(key)) {
            ElMessage.warning("请先在电脑上启动一次龙娘自习室，完成配对。")
            return
        }
        const response = await fetch("http://127.0.0.1:17849/pet", {
            method: "POST", headers: { "Content-Type": "application/json", "X-Study-Key": key },
            body: JSON.stringify({ command: "window", value: "open" }),
            signal: AbortSignal.timeout(1200), redirect: "error", cache: "no-store",
        }).catch(() => null)
        if (!response) {
            const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key))
            const id = Array.from(new Uint8Array(hash, 0, 12), b => b.toString(16).padStart(2, "0")).join("")
            location.href = "longniang-" + id + "://open"
        } else if (response.status === 403) {
            ElMessage.warning("配对已失效，请重新加载自习室扩展。")
        } else if (!response.ok) {
            ElMessage.warning("自习室正在启动，请稍后再试。")
        } else if (!(await chrome.tabs.getCurrent())) {
            window.close()
        }
    } catch {
        ElMessage.error("未能连接，请先从桌面打开龙娘自习室。")
    } finally {
        pending = false
    }
}
