const {contextBridge,ipcRenderer} = require("electron")
contextBridge.exposeInMainWorld("studio",{
    send:(command,value)=>ipcRenderer.send("ui",command,value),
    listen:callback=>ipcRenderer.on("studio",(_,key,value)=>callback(key,value))
})
