const { contextBridge, ipcRenderer } = require("electron")
let hit, receive
contextBridge.exposeInMainWorld("rigHost", {
    setHitTest(callback) { hit = callback },
    onPose(callback) {
        receive = callback
        const listener = (_, state) => callback(state)
        ipcRenderer.on("rig:pose", listener)
        return () => {
            ipcRenderer.removeListener("rig:pose", listener)
            if (receive === callback) receive = undefined
        }
    }
})

const send = (op, point) => ipcRenderer.send("rig:input", op, point)
let pointer = null, pass = false
function setPass(outside) {
    if (pass === outside) return
    pass = outside
    send(pass ? "pass" : "catch")
}
function contact(event, kind, target) {
    const rect = document.querySelector("canvas")?.getBoundingClientRect()
    if (!rect?.width || !rect.height) return { kind, x:0, y:0, part:null, side:null }
    const x = (event.clientX - rect.left) * 500 / rect.width
    const y = (event.clientY - rect.top) * 410 / rect.height
    const { part = null, side = null } = target ?? hit?.(x, y) ?? {}
    return { kind, x, y, part, side }
}
function hover(event) {
    if (pointer !== null) return
    const point = contact(event, "hover")
    if (!event.buttons) receive?.(point)
    setPass(!point.part)
}
window.addEventListener("mousemove", hover, true)
window.addEventListener("mouseleave", event => {
    if (pointer === null) receive?.(contact(event, "leave", {}))
})
window.addEventListener("pointerdown", event => {
    if (pointer !== null || !event.isPrimary) return
    const point = contact(event, "down")
    if (!point.part) return
    if (event.button === 2) return send("exit")
    if (event.button === 1) {
        event.preventDefault()
        return send("fly")
    }
    if (event.button !== 0) return
    pointer = event.pointerId
    document.documentElement.setPointerCapture(pointer)
    send("down", point)
}, true)
window.addEventListener("pointermove", event => {
    if (event.pointerId === pointer) send("move")
}, true)
function release(event) {
    if (event.pointerId !== pointer) return
    pointer = null
    send(event.type === "pointerup" ? "up" : "cancel", contact(event, "tap", {}))
    setPass(!contact(event, "hover").part)
}
for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) {
    window.addEventListener(name, release, true)
}
window.addEventListener("contextmenu", event => event.preventDefault(), true)
