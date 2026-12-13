const { contextBridge, ipcRenderer } = require("electron")
contextBridge.exposeInMainWorld("dragonHost", {
    ready: () => ipcRenderer.send("ready"),
    menu: (groups,point) => ipcRenderer.send("menu", groups,point),
    move: (x, y, size, settled) => ipcRenderer.send("move", x, y, size, settled),
    listen: listener => ipcRenderer.on("pet", (_, command, value) => listener(command, value)),
})
