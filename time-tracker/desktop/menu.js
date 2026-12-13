import { mountMenu } from "../dist_study_data/renderer/menu.js"

const root = document.getElementById("mount").attachShadow({mode:"closed"})
window.studio.listen((event,value)=>{
    if(event==="hideMenu") {
        root.querySelector("video")?.pause()
        return
    }
    if(event!=="menu")return
    const escape=mountMenu(root,value,"../dist_prod/static/images/120-01.webm",window.studio.send,{
        ...value.view,
        place:box=>window.studio.send("menuBounds",{...box,id:value.id}),
    })
    void root.querySelector("video")?.play().catch(()=>{})
    window.onkeydown=e=>{if(e.key==="Escape")escape()}
})
