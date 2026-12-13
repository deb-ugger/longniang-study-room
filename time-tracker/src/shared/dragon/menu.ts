export const modelSizes = [120,150,180,225,270,320]
type MenuData = {
    size: number
    groups: Record<string, Record<string,string>>
    displays: { title: string; area: unknown }[]
}

type Rect = { x: number; y: number; width: number; height: number }

interface Placement {
    width: number
    height: number
    x: number
    y: number
    place: (box: Rect & { regions: Rect[] }) => void
}

export function mountMenu(root: ShadowRoot, data: MenuData, src: string,
    send: (key: string, value?: unknown) => void, view: Placement) {
    const gap = 7
    const width = Math.min(184, Math.max(154,view.width-gap-160),view.width)
    const height = Math.min(350, view.height)
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(`
        * {box-sizing:border-box}
        section {
            position:absolute;top:0;left:0;overflow:auto;pointer-events:auto;max-height:${height}px;
            background:linear-gradient(145deg,#fff,#fbf7ff);color:#493961;
            box-shadow:0 3px 9px #4f32732c;border:1px solid #e5d6f6;border-radius:20px;
            font:600 18px/1.35 "Microsoft YaHei UI",sans-serif; padding:9px;
            scrollbar-width:thin;scrollbar-color:#ceb9e9 #faf6fd;
        }
        header {display:flex;align-items:center;gap:6px;height:43px;
            padding-left:4px;color:#684896;font-size:17px;margin-bottom:5px}
        video {width:46px;height:46px}
        button {
            display:flex;align-items:center;gap:10px;min-height:42px;width:100%;padding:6px 10px;
            cursor:pointer;font:inherit;color:inherit;border:none;border-radius:13px;background:none;
        }
        button:hover,button[aria-expanded=true] {background:#efe4fc;color:#68449b}
        button:focus-visible {outline:2px solid #9976d2;outline-offset:-2px}
        button:active {transform:scale(.97)}
        button span {color:#9867cb;width:22px;text-align:center}
        small {margin-left:auto;color:#786986;font-size:15px;font-weight:400}
        .close {color:#b05f7e}
        hr {border:none;border-top:1px solid #eee6f5;margin:5px 4px}
        .choices {display:grid;gap:5px;grid-template-columns:repeat(2,minmax(0,1fr));padding:8px}
        .choices[hidden]{display:none}
        .choices.single {grid-template-columns:1fr}
        .choices button {font-size:17px;justify-content:center;padding:7px 4px;
            min-height:39px;background:#f7f1ff;overflow-wrap:anywhere}
        .choices button:hover {background:#e8dcfa}
        .choices .chosen {background:#8863c4;color:white}
    `)
    root.adoptedStyleSheets = [sheet]
    const card = document.createElement("section")
    card.style.width = width+"px"
    const header = document.createElement("header")
    const video = root.querySelector("video") ?? document.createElement("video")
    video.autoplay = video.loop = video.muted = video.playsInline = true
    if (video.getAttribute("src") !== src) video.src = src
    header.append(video,"龙娘")
    const sub = document.createElement("section")
    sub.hidden = true
    card.append(header)
    // Keep the gap traversable without covering the empty part of the flyout.
    const bridge = document.createElement("div")
    bridge.style.cssText = "position:absolute;pointer-events:auto"
    root.replaceChildren(bridge,card,sub)
    let active: HTMLButtonElement | undefined
    function layout() {
        const h = card.offsetHeight
        // Anchor the visible card, excluding the transparent shadow margin.
        let x = Math.max(0,view.x+width <= view.width ? view.x : view.x-width)
        const y = Math.max(0,view.y+h <= view.height ? view.y : view.y-h)
        let left = x, right = x+width, top = y, bottom = y+h
        const regions: Rect[] = []
        bridge.hidden = !active
        if (active) {
            const sw = sub.offsetWidth, sh = sub.offsetHeight
            const flip = x+width+gap+sw > view.width
            if (flip && x < sw+gap && view.width >= width+sw+gap) x = sw+gap
            const sx = flip ? Math.max(0,x-gap-sw) : x+width+gap
            const sy = Math.max(0,Math.min(y+active.offsetTop-card.scrollTop-8,view.height-sh))
            left = Math.min(x,sx)
            right = Math.max(x+width,sx+sw)
            top = Math.min(y,sy)
            bottom = Math.max(bottom,sy+sh)
            const link = {
                x: flip ? sx+sw-left : x+width-left, y: Math.max(y,sy)-top,
                width: gap, height: Math.min(y+h,sy+sh)-Math.max(y,sy),
            }
            Object.assign(bridge.style, {
                left: link.x+"px", top: link.y+"px", width: gap+"px", height: link.height+"px",
            })
            regions.push({x:sx-left,y:sy-top,width:sw,height:sh},link)
            sub.style.left = (sx-left)+"px"
            sub.style.top = (sy-top)+"px"
        }
        card.style.left = (x-left)+"px"
        card.style.top = (y-top)+"px"
        regions.push({x:x-left,y:y-top,width,height:h})
        view.place({x:left,y:top,width:right-left,height:bottom-top,regions})
    }
    function collapse() {
        active?.setAttribute("aria-expanded","false")
        active = undefined
        sub.hidden = true
        layout()
    }
    function button(parent: HTMLElement, label: string, callback: () => void, icon="", trail="") {
        const b = document.createElement("button")
        if (icon) {
            const mark = document.createElement("span")
            mark.textContent = icon
            b.append(mark)
        }
        b.append(label)
        if (trail) {
            const end = document.createElement("small")
            end.textContent = trail
            b.append(end)
        }
        b.onclick = callback
        parent.append(b)
        return b
    }
    function open(name: string, trigger: HTMLButtonElement) {
        if (!card.isConnected) return
        if (active===trigger) return
        active?.setAttribute("aria-expanded","false")
        active = trigger
        active.setAttribute("aria-expanded","true")
        sub.replaceChildren()
        const screens = name==="移到屏幕"
        const available = Math.max(110,view.width-width-gap)
        sub.className = "choices single"
        sub.style.width = Math.min(screens ? 174 : 146,available)+"px"
        if (name==="模型大小") {
            for (const n of modelSizes) {
                const item = button(sub,n+" px",()=>send("size",n))
                if(n===data.size) item.className="chosen"
            }
        } else if (screens) {
            data.displays.forEach((d,i)=>button(sub,d.title,()=>send("display",i+1)))
            if(!data.displays.length) sub.append("正在获取屏幕…")
        } else {
            for(const [label,clip] of Object.entries(data.groups[name] ?? {}))
                button(sub,label,()=>send("react",clip))
        }
        sub.hidden=false
        if (sub.scrollHeight > sub.clientHeight && available >= 195) {
            sub.classList.remove("single")
            sub.style.width = Math.min(212,available)+"px"
        }
        sub.scrollTop=0
        layout()
    }
    const entries = [["表情","♡"],["新动作","✧"],["模型大小","↔"],["移到屏幕","▤"]] as const
    for(const [label,icon] of entries) {
        const b: HTMLButtonElement = button(card,label,()=>open(label,b),icon,"›")
        b.setAttribute("aria-expanded","false")
        b.onpointermove = () => open(label,b)
        b.onkeydown = event => {
            if(event.key==="ArrowRight"){
                open(label,b)
                sub.querySelector("button")?.focus()
            }
        }
    }
    card.append(document.createElement("hr"))
    const show = button(card,"打开自习室",()=>send("open"),"⌂")
    const exit = button(card,"退出自习室",()=>send("exit"),"⏻")
    exit.className="close"
    show.onpointerenter=exit.onpointerenter=collapse
    card.onscroll=layout
    const back = () => {
        const trigger=active
        collapse()
        trigger?.focus()
    }
    sub.onkeydown = event => {if(event.key==="ArrowLeft") back()}
    layout()
    return () => active ? back() : send("close")
}
