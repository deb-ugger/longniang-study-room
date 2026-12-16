const { contextBridge, ipcRenderer } = require("electron")
contextBridge.exposeInMainWorld("rigHost", {
    onPose(callback) {
        const listener = (_, state) => callback(state)
        ipcRenderer.on("rig:pose", listener)
        return () => ipcRenderer.removeListener("rig:pose", listener)
    }
})

const send = op => ipcRenderer.send("rig:input", op)
let pointer = null, pass = false
function hover(event) {
    if (pointer !== null) return
    const outside = ((event.clientX - 250) / 194) ** 2 + ((event.clientY - 206) / 184) ** 2 > 1
    if (pass === outside) return
    pass = outside
    send(pass ? "pass" : "catch")
}
window.addEventListener("mousemove", hover, true)
window.addEventListener("pointerdown", event => {
    if (pointer !== null || !event.isPrimary) return
    if (event.button === 2) return send("exit")
    if (event.button === 1) {
        event.preventDefault()
        return send("fly")
    }
    if (event.button !== 0) return
    pointer = event.pointerId
    document.documentElement.setPointerCapture(pointer)
    send("down")
}, true)
window.addEventListener("pointermove", event => {
    if (event.pointerId === pointer) send("move")
}, true)
function release(event) {
    if (event.pointerId !== pointer) return
    pointer = null
    send(event.type === "pointerup" ? "up" : "cancel")
    hover(event)
}
for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) {
    window.addEventListener(name, release, true)
}
window.addEventListener("contextmenu", event => event.preventDefault(), true)
