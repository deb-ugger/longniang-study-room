const $ = id => document.getElementById(id)
const send = window.studio.send
const kinds = ["学习","娱乐","其他"]
const colors = ["var(--study)","var(--play)","var(--other)"]
const sum = values => values.reduce((a,b)=>a+b,0)
let data, filter = "全部"
function element(tag, text, className) {
    const node = document.createElement(tag)
    if (text !== undefined) node.textContent = text
    if (className) node.className = className
    return node
}
function time(seconds) {
    return [seconds/3600, seconds/60%60, seconds%60].map(value => String(Math.floor(value)).padStart(2,"0")).join(":")
}
function brief(sec) {
    if (!sec) return ""
    if (sec < 60) return Math.round(sec)+"s"
    return sec < 3600 ? Math.floor(sec/60)+"m" : (sec/3600).toFixed(1)+"h"
}
function select(id,value){
    for(const b of $(id).children) b.setAttribute("aria-pressed",String(b.dataset.value===String(value)))
}
function segment(id,action) {
    $(id).onclick = e => {
        const button = e.target.closest("button")
        if (button) action(button.dataset.value)
    }
}
function drawStats() {
    const week = Object.entries(data.history)
    const totals = kinds.map((_,i)=>sum(week.slice(-data.days).map(([,values])=>values[i])))
    const total = sum(totals)
    const portions = totals.map(value=>total ? value*100/total : 0)
    const rounded = portions.map(Math.floor)
    if (total) {
        const order = [0,1,2].sort((a,b)=>(portions[b]-rounded[b])-(portions[a]-rounded[a]))
        for (const index of order.slice(0,100-sum(rounded))) rounded[index]++
    }
    $("summaryTitle").textContent = data.days===1 ? "今日时长" : "近七天时长"
    $("total").textContent = time(total)
    $("legend").replaceChildren()
    let start = 0
    const slices = totals.map((sec,i)=>{
        const percent = total ? 100*sec/total : 0
        const row = element("div")
        const name = element("span",kinds[i])
        const dot = element("i",undefined,"dot")
        dot.style.background = colors[i]
        name.prepend(dot)
        row.append(name,element("strong",time(sec)),element("small",rounded[i]+"%"))
        $("legend").append(row)
        const slice = colors[i]+" "+start+"% "+(start+percent)+"%"
        start += percent
        return slice
    })
    document.querySelector(".ring").style.background = total ? "conic-gradient("+slices.join(",")+")" : "#eee7f7"
    $("bars").replaceChildren()
    const max = Math.max(1,...week.map(([,v])=>sum(v)))
    $("chartInfo").textContent = "学习合计 "+time(sum(week.map(([,v])=>v[0])))
    week.forEach(([day,values],index)=>{
        const length = sum(values)
        const col = element("div",undefined,"day")
        col.title = day+"\n"+values.map((v,i)=>kinds[i]+"  "+time(v)).join("\n")
        const bar = element("div",undefined,"bar")
        bar.style.height = "calc((100% - 47px) * "+length/max+")"
        values.forEach((v,i)=>{
            const piece = element("div")
            piece.style.background = colors[i]
            piece.style.flex = String(v)
            bar.append(piece)
        })
        col.append(element("b",brief(length)),bar,element("small",index===6?"今天":day.slice(5).replace("-","/")))
        $("bars").append(col)
    })
}
function groupKind(row){
    if (row.override) return row.override
    const used = kinds.filter((_,i)=>row.times[i]>0)
    return used.length>1 ? "混合" : used[0] || "自动"
}
function classify(row){
    $("siteName").textContent = row.host
    $("breakdown").textContent = kinds.map((kind,i)=>kind+" "+time(row.times[i])).join("　")
    $("categories").replaceChildren()
    for (const kind of [...kinds,"自动"]){
        const b=element("button",kind,(row.override||"自动")===kind?"choice":"")
        b.onclick=()=>{
            send("classify",{host:row.host,kind})
            $("classification").close()
        }
        $("categories").append(b)
    }
    $("classification").showModal()
}
const icons = new Map()
const rowNodes = new Map()
const toggles = {全部:new Map(), 网站:new Map()}
const details = new Set()
const appLabels = {
    "chatgpt.exe":"ChatGPT","dopus.exe":"Directory Opus","dsh next.exe":"DSH NEXT",
    "explorer.exe":"文件资源管理器","snipaste.exe":"Snipaste","code.exe":"VS Code",
    "llmchat.exe":"LLMChat","steamwebhelper.exe":"Steam Web Helper","electron.exe":"Electron",
}
function nameOf(row){
    if(row.browser) return row.source
    if(row.source==="应用") return appLabels[row.host] || row.host.replace(/\.exe$/i,"")
    return row.host
}
function browserRow(source,children){
    const times = kinds.map((_,i)=>sum(children.map(r=>r.times[i])))
    return {
        source, browser:true, host:source, children, times, total:sum(times),
        media:sum(children.map(r=>r.media)),
    }
}
function visibleRows(){
    const query=$("search").value.toLowerCase().trim()
    const apps=[], browsers=new Map()
    for (const row of data.rows){
        const app=row.source==="应用"
        if ((app && filter==="网站") || (!app && filter==="应用")) continue
        const text=[row.host,row.source,nameOf(row),...Object.keys(row.domains || {})].join(" ").toLowerCase()
        if(!text.includes(query)) continue
        if (app) apps.push(row)
        else {
            if(!browsers.has(row.source)) browsers.set(row.source,[])
            browsers.get(row.source).push(row)
        }
    }
    const parents=Array.from(browsers,([source,children])=>browserRow(source,children))
    const top=[...parents,...apps].sort((a,b)=>Number(!!b.browser)-Number(!!a.browser) || b.total-a.total)
    $("count").textContent=(apps.length+sum(parents.map(p=>p.children.length)))+" 项"
    const visible=[]
    for (const row of top){
        if(!row.browser){
            visible.push({...row,key:"app/"+row.host})
            continue
        }
        const expanded=toggles[filter].get(row.source) ?? (filter==="网站" || !!query)
        visible.push({...row,key:"browser/"+row.source,expanded})
        if(!expanded)continue
        for(const site of row.children){
            const key=row.source+"/"+site.host
            const domains=Object.entries(site.domains || {})
            const split=domains.length>1
            visible.push({...site,key,site:true,split,expanded:details.has(key)})
            if(split && details.has(key)){
                for(const [host,times] of domains){
                    const historical=!!times.legacy
                    visible.push({key:key+"/"+host,host:historical?"早期未区分的播放":host,
                        detail:true,source:row.source,...times})
                }
            }
        }
    }
    return visible
}
function needsContrast(img){
    const canvas=document.createElement("canvas")
    canvas.width=canvas.height=24
    const ctx=canvas.getContext("2d")
    ctx.drawImage(img,0,0,24,24)
    const pixels=ctx.getImageData(0,0,24,24).data
    let visible=0, light=0
    for(let i=0;i<pixels.length;i+=4){
        const alpha=pixels[i+3]
        if(alpha<32)continue
        visible+=alpha
        if(Math.min(pixels[i],pixels[i+1],pixels[i+2])>215)light+=alpha
    }
    return visible>0 && light/visible>.85
}
// Windows supplies the same generic executable icon for these system hosts.
const systemGlyphs = {
    "taskmgr.exe": ["#127eb6", "M5 17h14M6 13l4-5 3 4 5-7"],
    "searchhost.exe": ["#3263cf", "M15 15l5 5M16 10a6 6 0 1 1-12 0 6 6 0 1 1 12 0"],
    "applicationframehost.exe": ["#6283bd", "M4 5h16v14H4zM4 9h16M8 9v10"],
    "pickerhost.exe": ["#ce8820", "M4 18V6h6l2 2h8v10zM4 11h16"],
    "shellexperiencehost.exe": ["#8560c2", "M12 4l9 5-9 5-9-5zM4 14l8 5 8-5"],
    "shellhost.exe": ["#198e88", "M4 5h16v12H4zM9 20h6M12 17v3"],
}
function systemIcon(host){
    const glyph = systemGlyphs[host]
    if(!glyph)return
    const [color,path]=glyph
    return "data:image/svg+xml,"+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="6" fill="${color}"/><path d="${path}" fill="none" stroke="white" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/></svg>`)
}
function iconFor(row){
    const key=row.browser?"应用/"+row.source:row.source+"/"+row.host
    const icon=element("span",nameOf(row).slice(0,1).toUpperCase(),"initial")
    const url=(row.source==="应用" && systemIcon(row.host)) || icons.get(key)
    if(url){
        const img=element("img")
        img.alt=""
        img.onload=()=>icon.classList.toggle("contrast",needsContrast(img))
        img.onerror=()=>{icon.classList.remove("loaded");icon.textContent=nameOf(row).slice(0,1).toUpperCase()}
        img.src=url
        icon.classList.add("loaded")
        icon.replaceChildren(img)
    }
    icon.dataset.icon=key
    return icon
}
function buildRow(row){
    const node=element("div",undefined,"grid row"+(row.browser?" browser":row.detail?" detail":row.site?" site":" app"))
    const name=element("div",undefined,"name")
    name.title=row.host
    if(!row.detail)name.append(iconFor(row))
    name.append(element("strong",nameOf(row)))
    const editable=!row.browser && !row.detail
    const tag=element(editable?"button":"span",undefined,editable?"tag":"group-label")
    if(editable)tag.onclick=()=>classify(node.record)
    node.append(name,element("span","","source"),tag,element("span","","media"),element("span","","elapsed"))
    return node
}
function drawRows(){
    if (!data) return
    const rows=visibleRows(),list=$("list")
    if(!rows.length){
        list.replaceChildren(element("div",$("search").value?"没有匹配的记录":"这一栏暂时没有记录","empty"))
        rowNodes.clear()
        return
    }
    list.querySelector(".empty")?.remove()
    const keys=new Set(rows.map(r=>r.key))
    for(const [key,node] of rowNodes){
        if(!keys.has(key)){ node.remove();rowNodes.delete(key) }
    }
    rows.forEach((row,index)=>{
        let node=rowNodes.get(row.key)
        if(!node){
            node=buildRow(row)
            rowNodes.set(row.key,node)
        }
        node.record=row
        const [name,source,tag,media,total]=node.children
        const icon=name.querySelector(".initial")
        if(icon && icons.has(icon.dataset.icon) && !icon.classList.contains("loaded"))icon.replaceWith(iconFor(row))
        if(row.browser || row.split){
            name.setAttribute("role","button")
            name.tabIndex=0
            name.setAttribute("aria-expanded",String(row.expanded))
            name.title=(row.expanded?"折叠 ":"展开 ")+row.host
            name.onclick=()=>{
                const item=node.record
                if(item.browser)toggles[filter].set(item.source,!item.expanded)
                else if(item.expanded)details.delete(item.key)
                else details.add(item.key)
                drawRows()
            }
            name.onkeydown=e=>{
                if(e.key==="Enter"||e.key===" "){e.preventDefault();name.click()}
            }
        }
        if(row.browser)node.onclick=e=>{if(!name.contains(e.target)) name.click()}
        source.textContent=row.browser?row.children.length+" 个网站":row.detail?"子域名":row.source
        if(row.browser||row.detail) tag.textContent=row.browser?"合计":""
        else {
            tag.textContent=tag.dataset.kind=groupKind(row)
            tag.title="修改 "+row.host+" 的分类"
        }
        media.textContent=row.media?time(row.media):"—"
        total.textContent=time(row.total)
        if(list.children[index]!==node)list.insertBefore(node,list.children[index]||null)
    })
}
let method="focus"
let toastTimer
function toast(message) {
    $("message").textContent=message
    $("message").hidden=false
    clearTimeout(toastTimer)
    toastTimer=setTimeout(()=>$("message").hidden=true,5000)
}
function setup(methodName){
    method=methodName
    const cycles=method==="pomodoro"
    for (const button of $("methods").children) button.setAttribute("aria-pressed",String(button.dataset.method===method))
    $("minutes").value=cycles?25:45
    for(const id of ["rest","rounds"]){
        $(id).parentElement.hidden=!cycles
        $(id).disabled=!cycles
    }
    $("clockError").textContent=""
}
for(const button of $("methods").children) button.onclick=()=>setup(button.dataset.method)
$("focusButton").onclick=()=>{setup(method);$("focusSetup").showModal()}
$("clockForm").onsubmit=e=>{
    e.preventDefault()
    const sites=$("sites").value.toLowerCase().split(/[\s,，]+/).filter(Boolean)
    if (sites.length>50 || sites.some(h=>!/^[a-z0-9][a-z0-9.-]{0,252}$/.test(h))){
        $("clockError").textContent="请填写网站域名，例如 bilibili.com"
        return
    }
    send("focus.start",{method,minutes:Number($("minutes").value),rest:Number($("rest").value),rounds:Number($("rounds").value),sites})
}
$("focusPause").onclick=()=>send(data.focus.paused?"focus.resume":"focus.pause")
$("stop").onclick=()=>send("focus.stop")
$("skip").onclick=()=>send("focus.skip")
function updateTimer(){
    const f=data.focus
    const active=!!f && f.phase!=="idle"
    $("focusButton").hidden=active
    $("focusPause").hidden=$("stop").hidden=!active
    $("skip").hidden=!active || f.phase!=="break"
    if(!active)return
    $("focusSetup").close()
    $("headline").textContent=time(f.remaining).replace(/^00:/,"")
    const phase=f.phase==="break"?"休息":f.method==="pomodoro"?"番茄钟":"深度专注"
    $("activity").textContent=phase+(f.method==="pomodoro"?" · 第 "+f.round+" / "+f.rounds+" 轮":"")+(f.paused?" · 已暂停":"")
    $("focusPause").textContent=f.paused?"继续":"暂停"
}
function updateBrowsers(){
    const box=$("webOptions")
    box.hidden=!data.web
    for(const [name,enabled] of Object.entries(data.browserOptions??{})){
        let input=document.getElementById("show-"+name)
        if(!input){
            const label=element("label")
            input=element("input")
            input.type="checkbox"
            input.id="show-"+name
            input.onchange=()=>send("browsers",{[name]:input.checked})
            label.append(input,name)
            label.title="在 "+name+" 显示龙娘"
            box.append(label)
        }
        input.checked=enabled
    }
}
function viewCommand(event,value){
    if(event==="chime" || event==="error") toast(value)
    if(event==="filter"){
        filter=value
        select("filter",filter)
        drawRows()
    }
    if(event==="search"){
        $("search").value=value
        drawRows()
    }
    if(event==="expand"){
        if(value.key.includes("/")){
            if(value.expanded) details.add(value.key)
            else details.delete(value.key)
        }else toggles[filter]?.set(value.key,value.expanded)
        drawRows()
    }
    if(event==="window"){
        if(value==="confirmExit"){
            const dialog=$("confirmExit")
            const timing=data?.focus && data.focus.phase!=="idle"
            $("exitNote").textContent=timing
                ? "退出会结束本轮计时，并停止监督。想保留进度，可以取消后点右上角的 × 收到系统托盘。"
                : "退出后，监督计时会停止，龙娘也会离开。想继续计时，可以点右上角的 × 收到系统托盘。"
            if(!dialog.open)dialog.showModal()
            $("cancelExit").focus()
        }
        if(value==="closeDialog")document.querySelector("dialog[open]")?.close()
        if(value==="guide")$("guide").showModal()
        if(value==="focus"&&!$("focusButton").hidden)$("focusButton").click()
    }
}

function draw(){
    select("mode",data.web?"web":"desktop")
    select("period",data.days)
    $("toggle").disabled=false
    $("toggle").textContent=data.enabled?"Ⅱ　暂停监督":"▷　继续监督"
    $("state").classList.toggle("running",data.enabled)
    $("stateText").textContent=data.enabled?"监督中":"已暂停"
    $("headline").textContent=!data.enabled?"歇一会儿吧":data.current?"小龙陪你专心一会儿":"今天，从哪儿接着学？"
    $("activity").textContent=!data.enabled?"准备好了，再一起出发。":data.current?"当前 · "+data.current:data.playing.length?"正在播放 · "+data.playing.join("、"):"等你切到网页或应用"
    $("hint").textContent=data.options?.dnd?"勿扰模式已开启":"娱乐满 30 秒、2 分钟、5 分钟提醒，10 分钟"+(data.options?.block?"拦截":"可选拦截")
    for (const [name,status] of Object.entries(data.browsers)){
        const label=$(name.toLowerCase())
        label.className=status==="已连接"?"online":status==="请重载"?"legacy":""
        label.textContent=name+" "+status
    }
    updateTimer()
    updateBrowsers()
    drawStats()
    drawRows()
}
select("filter",filter)
segment("mode",value=>send("mode",value))
segment("period",value=>send("days",Number(value)))
segment("filter",value=>{filter=value;select("filter",value);$("list").scrollTop=0;drawRows()})
$("search").oninput=drawRows
$("toggle").onclick=()=>send("enable",!data.enabled)
$("connect").onclick=()=>$("guide").showModal()
$("copy").onclick=()=>{send("copy");$("copy").textContent="路径已复制"}
for(const b of document.querySelectorAll("[data-browser]"))b.onclick=()=>send("browser",b.dataset.browser)
for(const b of document.querySelectorAll("[data-send]"))b.onclick=()=>send(b.dataset.send)
$("leaveStudio").onclick=()=>{
    if(!$("confirmExit").open)return
    $("confirmExit").close()
    send("confirmedExit")
}
for(const b of document.querySelectorAll("[data-close]"))b.onclick=()=>b.closest("dialog").close()
function drawReview(){
    const r=data.review
    if(!r)return
    $("reviewDate").textContent=r.day
    $("reviewTime").textContent=time(r.study)
    $("goalText").textContent="目标 "+r.goal+" 分钟 · "+Math.floor(r.study/60/r.goal*100)+"%"
    $("goalProgress").max=r.goal*60
    $("goalProgress").value=r.study
    $("streak").textContent="连续学习 "+r.streak+" 天"
    $("longest").textContent=time(r.longest)
    $("distractions").textContent=r.count+" 次"
    $("away").textContent=time(r.away)
    $("average").textContent=r.average==null?"—":time(r.average)
    const peak=Math.max(...r.hours)
    const hour=r.hours.indexOf(peak)
    $("peak").textContent=peak?hour+"–"+(hour+1)+" 时 · "+(peak<60?Math.round(peak)+" 秒":Math.floor(peak/60)+" 分钟"):"还没有学习记录"
    const chart=$("hourChart")
    r.hours.forEach((value,i)=>{
        const bar=chart.children[i]||element("i")
        bar.title=i+":00 – "+(i+1)+":00　"+time(value)
        bar.dataset.label=i%3===0?String(i).padStart(2,"0"):""
        bar.style.height=value?Math.max(5,value*100/peak)+"%":"0%"
        bar.style.background=value===0?"#e8ddf8":value===peak?"#ee91aa":""
        if(!bar.parentNode)chart.append(bar)
    })
}
const ruleFields={domain:"域名",page:"指定页面",path:"网址路径",title:"网页标题",regex:"正则表达式",app:"应用名"}
const examples={page:"www.bilibili.com/video/BV…/",domain:"bilibili.com",path:"/video/",title:"课程",regex:"匹配网址或标题",app:"code.exe"}
function addRule(rule={}){
    const list=$("rules")
    const row=element("div")
    function dropdown(entries,value,label){
        const input=element("select")
        input.setAttribute("aria-label",label)
        for(const [key,title] of Object.entries(entries))input.add(new Option(title,key))
        if(value)input.value=value
        return input
    }
    const field=dropdown(ruleFields,rule.field,"匹配字段")
    const match=element("input")
    match.required=true
    match.maxLength=160
    match.value=rule.match||""
    match.setAttribute("aria-label","匹配内容")
    field.onchange=()=>match.placeholder=examples[field.value]
    field.onchange()
    const kind=dropdown(Object.fromEntries(kinds.map(k=>[k,k])),rule.kind,"分类")
    row.append(field,match,kind)
    for(const [text,label,action] of [
        ["↑","上移",()=>row.previousElementSibling?.before(row)],
        ["↓","下移",()=>row.nextElementSibling?.after(row)],
        ["×","删除",()=>row.remove()],
    ]){
        const button=element("button",text)
        button.type="button"
        button.title=label
        button.setAttribute("aria-label",label)
        button.onclick=()=>{action();ruleOrder()}
        row.append(button)
    }
    list.append(row)
    if(!rule.field)match.focus()
}
function ruleOrder(){
    const rows=$("rules").children
    for(const row of rows){
        row.children[3].disabled=!row.previousElementSibling
        row.children[4].disabled=!row.nextElementSibling
    }
    $("addRule").disabled=rows.length>=40
}
const switches=["block","auto","dnd","petHidden"]
$("addRule").onclick=()=>{addRule();ruleOrder()}
$("openPrefs").onclick=()=>{
    const cfg=data.options
    for(const key of ["goal","idle","folder"])$(key).value=cfg[key]
    for(const key of switches)$(key).checked=cfg[key]
    $("autostart").checked=data.autostart
    $("rules").replaceChildren()
    cfg.rules.forEach(addRule)
    ruleOrder()
    $("prefsNotice").textContent=""
    $("preferences").showModal()
}
$("prefsForm").onsubmit=event=>{
    event.preventDefault()
    const rules=Array.from($("rules").children,row=>{
        const [field,match,kind]=row.children
        return {field:field.value,match:match.value.trim(),kind:kind.value}
    })
    const cfg={rules,folder:$("folder").value.trim(),goal:$("goal").valueAsNumber,idle:$("idle").valueAsNumber}
    for(const key of switches)cfg[key]=$(key).checked
    if(cfg.auto&&!cfg.folder){
        $("prefsNotice").textContent="请先选择导出目录"
        return
    }
    send("options",cfg)
    if($("autostart").checked!==!!data.autostart)send("autostart",$("autostart").checked)
    $("prefsNotice").textContent="正在保存…"
    pendingOptions=cfg
}
let pendingOptions
$("preferences").onclose=()=>pendingOptions=null
$("openReview").onclick=()=>{
    drawReview()
    $("exportNotice").textContent=""
    $("review").showModal()
}
$("reviewPrefs").onclick=()=>$("openPrefs").click()
$("exportToday").onclick=()=>{
    if(!data.options.folder){
        $("openPrefs").click()
        $("prefsNotice").textContent="请先选择并保存导出目录"
        return
    }
    send("export")
}
$("allow").onclick=()=>send("allow",300)
function journalEvent(event,value){
    if(event==="panelVisible"){
        const video=document.querySelector(".mascot")
        if(value&&!matchMedia("(prefers-reduced-motion: reduce)").matches)video.play().catch(()=>{})
        else video.pause()
    }
    if(event==="folderSelected")$("folder").value=value
    if(event==="notice"||event==="error"){
        if(event==="error")pendingOptions=null
        if($("preferences").open)$("prefsNotice").textContent=value
        else if($("review").open)$("exportNotice").textContent=value
        else if(event==="notice")toast(value)
    }
    if(event!=="stats")return
    $("openPrefs").disabled=!value.options
    $("openReview").disabled=!value.review
    if($("review").open)drawReview()
    $("allow").hidden=!value.options?.block
    if(pendingOptions&&Object.keys(pendingOptions).every(k=>JSON.stringify(pendingOptions[k])===JSON.stringify(value.options[k]))){
        $("preferences").close()
        if($("review").open)$("exportNotice").textContent="设置已保存"
        else toast("设置已保存")
    }
}

window.studio.listen((event,value)=>{
    viewCommand(event,value)
    if(event==="stats"){data=value;draw()}
    journalEvent(event,value)
    if(event==="icons"){
        for(const [key,url] of Object.entries(value))icons.set(key,url)
        drawRows()
    }
})
