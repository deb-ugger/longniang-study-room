import { daypart } from "../dist_study_data/renderer/daypart.js"

const [clip, line] = daypart().reminder
document.querySelector("video").src = "../dist_prod/static/images/160-" + clip + ".webm"
document.querySelector("p").textContent = line

window.studio.listen((event, minutes)=>{
    if(event==="minutes")document.getElementById("minutes").textContent="已经看了 "+minutes+" 分钟啦"
})
document.getElementById("study").onclick=()=>window.studio.send("studying")
document.getElementById("return").onclick=()=>window.studio.send("dismiss")
