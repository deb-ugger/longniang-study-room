import { createPlayer } from "./player.js"
import { daypart } from "./daypart.js"
import { createTouch, type TouchScene } from "./touch.js"

export interface Area { x: number; y: number; width: number; height: number }
export interface Surface {
    source: (key: string) => string
    areas: () => Area[]
    position?: (x: number, y: number, size: number, settled: boolean) => void
}

export const expressions: Record<string, string> = {
    招手: "01", 得意: "05", 贴贴: "08", 傲娇: "09", 小生气: "13", 困倦: "14",
    庆祝: "18", 比心: "20", 翻绘本: "idle03", 抱枕头: "idle04", 抱尾巴: "idle06", 看资料: "work04",
}
export const extras = { 写代码: "coding", 拍尾巴: "tail", 敲桌子: "knock", 伸懒腰: "stretch", 撸猫: "cat", 吐泡泡: "bubbles" }

export function createDragon(surface: Surface) {
    const host = document.createElement("div")
    host.style.cssText = "all:initial;display:block!important;position:fixed!important;z-index:2147483646!important;right:18px;bottom:20px;width:134px!important;overflow:visible!important;cursor:grab;touch-action:none;user-select:none"
    const shadow = host.attachShadow({ mode: "closed" })
    const pet = document.createElement("div")
    pet.setAttribute("aria-label", "龙娘")
    pet.title = "轻点互动，鼠标在头顶来回滑动摸头，按住拖动"
    pet.style.cssText = "position:relative;width:100%;aspect-ratio:1;cursor:grab"
    const bubble = document.createElement("div")
    bubble.style.cssText = "position:absolute;left:50%;transform:translateX(-50%);width:max-content;max-width:min(278px,95vw);box-sizing:border-box;padding:8px 15px;background:linear-gradient(120deg,#fffafd,#f6ecff);color:#4e306c;border:1px solid #d7b8ef;border-radius:22px;box-shadow:0 3px 8px #69438429;font:700 19px/1.4 'Microsoft YaHei UI',sans-serif;text-align:center;z-index:2;pointer-events:none"
    const tail = document.createElement("span")
    tail.style.cssText = "position:absolute;bottom:-6px;left:48%;width:10px;height:10px;background:#f9f2ff;border:solid #dfc8f1;border-width:0 1px 1px 0;transform:rotate(45deg)"
    const speech = document.createElement("span")
    bubble.append(speech, tail)
    bubble.hidden = true
    shadow.append(bubble, pet)
    const motion = !matchMedia("(prefers-reduced-motion: reduce)").matches

    const player = createPlayer(pet, surface.source, () => {
        if (action !== "flight") {
            action = ""
            idle()
        }
    })
    let mood = "rest"
    let action = ""
    let nextBreak = performance.now() + 15000
    let leisure = 0
    let period = daypart()
    let click = 0
    let greeted = false
    let visible = false
    let size = 0
    let left = 0
    let top = 0
    let frame = 0
    let speechTimer = 0
    let queued = ""
    const touch = createTouch()
    let activePointer: number | undefined
    let feedback: Animation | undefined
    let lastClipAt = -Infinity
    let touchTimer = 0
    let reminderUntil = 0
    let manual = false

    function play(name: string, temporary = false, speed = 1) {
        manual = false
        action = temporary ? name : ""
        player.play(name, temporary, speed)
    }

    function react(name: string) {
        if (!visible) return
        clearTimeout(touchTimer)
        if (action === "flight" || action === "drag") queued = name
        else {
            play(name, true)
            manual = true
        }
    }

    function idle() {
        if (!visible || action) return
        if (queued) {
            const name = queued
            queued = ""
            react(name)
        } else if (period !== daypart()) {
            period = daypart()
            click = leisure = 0
            nextBreak = performance.now() + 18000
            play(period.hello[0], true)
            if (mood !== "study" && bubble.hidden) say(period.hello[1])
        } else if (performance.now() >= nextBreak) {
            nextBreak = performance.now() + 18000
            const pool = mood === "study" ? period.study : period.idle
            play(pool[leisure++ % pool.length]!, true)
        } else play(mood === "study" ? "work04" : "idle")
    }

    function say(line: string, delay = 4000) {
        speech.textContent = "✦ " + line
        bubble.hidden = false
        positionSpeech()
        clearTimeout(speechTimer)
        speechTimer = window.setTimeout(() => bubble.hidden = true, delay)
    }

    function positionSpeech() {
        if (bubble.hidden) return
        const box = areaAt(left+size/2,top+size/2)
        const center = left+size/2
        const margin = bubble.getBoundingClientRect().width/2 + 8
        const shift = Math.min(box.x+box.width-margin, Math.max(box.x+margin, center))-center
        const hostBox = host.getBoundingClientRect()
        const actual = hostBox.left + hostBox.width/2
        const edge = Math.min(innerWidth-margin,Math.max(margin,actual))
        const delta = surface.position ? edge-actual : shift
        bubble.style.left = (size/2+delta) + "px"
        tail.style.left = (bubble.offsetWidth/2-delta*devicePixelRatio-5) + "px"
    }

    function areaAt(x: number, y: number) {
        const areas = surface.areas()
        const distance = (a: Area) => Math.hypot(
            Math.max(a.x-x, x-a.x-a.width, 0), Math.max(a.y-y, y-a.y-a.height, 0))
        return areas.reduce((a,b) => distance(a) <= distance(b) ? a : b)
    }

    function bounds(x: number, y: number) {
        const area = areaAt(x + size/2, y + size/2)
        const pad = Math.ceil(size/8)
        return {
            left: area.x + pad, top: area.y,
            right: Math.max(area.x+pad, area.x + area.width - size - pad),
            bottom: Math.max(area.y, area.y + area.height - size),
        }
    }

    function move(x: number, y: number, settled = false) {
        const box = bounds(x,y)
        left = Math.max(box.left, Math.min(box.right, x))
        top = Math.max(box.top, Math.min(box.bottom, y))
        const nearTop = top - box.top < 92
        bubble.style.bottom = nearTop ? "auto" : "95%"
        bubble.style.transformOrigin = nearTop ? "top center" : "bottom center"
        bubble.style.top = nearTop ? (surface.position ? "4%" : "99%") : "auto"
        tail.style.display = nearTop ? "none" : "block"
        if (surface.position) {
            host.style.left = Math.max(Math.ceil(size/8), Math.ceil((300-size)/2)) + "px"
            host.style.top = "94px"
            surface.position(left, top, size, settled)
        } else {
            host.style.left = left + "px"
            host.style.top = top + "px"
        }
        host.style.bottom = host.style.right = "auto"
        positionSpeech()
    }

    function resize(pixels: number) {
        const scale = surface.position ? 1 : devicePixelRatio
        const width = Math.min(pixels/scale, surface.position ? pixels : Math.min(innerWidth*.8,innerHeight))
        if (width === size) return
        bubble.style.transformOrigin = "bottom center"
        bubble.style.transform = "translateX(-50%) scale(" + 1/scale + ")"
        bubble.style.maxWidth = Math.min(278,(innerWidth-20)*scale) + "px"
        const x = left+(size-width)/2, y = top+size-width
        size = width
        host.style.setProperty("width", width+"px", "important")
        if (visible) {
            move(x,y,true)
            player.resize()
        }
    }

    function show(x?: number, y?: number) {
        if (visible) return
        document.documentElement.append(host)
        visible = true
        const area = surface.areas()[0]!
        move(x ?? area.x+area.width-size-Math.max(18, Math.ceil(size/8)), y ?? area.y+area.height-size-20)
        if (!greeted && surface.position) {
            greeted = true
            period = daypart()
            play(period.hello[0], true)
            if (mood !== "study") say(period.hello[1])
            return
        }
        idle()
    }

    function hide() {
        if (!visible) return
        visible = false
        cancelAnimationFrame(frame)
        clearTimeout(touchTimer)
        feedback?.cancel()
        touch.reset()
        activePointer = undefined
        host.onpointermove = host.onpointerup = host.onpointercancel = host.onlostpointercapture = null
        reminderUntil = 0
        lastClipAt = -Infinity
        player.stop()
        clearTimeout(speechTimer)
        bubble.hidden = true
        action = queued = ""
        host.remove()
    }
    function toss(vx: number, vy: number) {
        let x = left, y = top
        const airborne = y < bounds(x,y).bottom - 20 || vy < -240
        const glide = airborne && Math.random() < .5
        let bounced = false
        let descending = false
        let height = 0
        let previous = performance.now()
        const step = (now: number) => {
            if (!host.isConnected) return
            const elapsed = Math.max(0, Math.min(.05, (now - previous) / 1000))
            previous = now
            const box = bounds(x, y)
            const { right, bottom: floor } = box
            if (descending) {
                const progress = player.progress()
                vx *= Math.exp(-1.18 * elapsed)
                x = Math.max(box.left, Math.min(right, x + vx * elapsed))
                y = floor - height * (1 - progress * progress * (3 - 2 * progress))
                move(x, y, progress >= 1)
                if (progress < 1) frame = requestAnimationFrame(step)
                else {
                    action = ""
                    nextBreak = performance.now() + 12000
                    idle()
                }
                return
            }
            const steps = Math.max(1, Math.ceil(elapsed * 180))
            const dt = elapsed / steps
            for (let i = 0; i < steps; i++) {
                vy += 1400 * dt
                const highBounce = bounced && floor - y >= Math.max(80, size * .6)
                if (vy >= 0 && (glide || highBounce)) {
                    height = Math.max(1, floor - y)
                    const ratio = Math.min(1, height / Math.max(1, floor-box.top))
                    const rate = glide ? 1.35 - .35 * ratio : 1.2 - .4 * ratio
                    const flight = vx < 0 ? "move03left" : "move03right"
                    descending = true
                    vx = Math.max(-450, Math.min(450, vx))
                    play(glide ? flight : "spin", true, rate)
                    action = "flight"
                    break
                }
                x += vx * dt
                y += vy * dt
                if (x < box.left || x > right) vx *= -.78
                if (y < box.top) vy *= -.78
                if (y >= floor && vy >= 0) {
                    if (vy > 200) squash()
                    bounced = true
                    vy = vy > 40 ? -.78 * vy : 0
                    if (!vy) vx *= Math.exp(-2.05 * dt)
                }
                x = Math.max(box.left, Math.min(x, right))
                y = Math.max(box.top, Math.min(y, floor))
            }
            move(x, y)
            if (descending || y < floor || vy || Math.abs(vx) >= 12) frame = requestAnimationFrame(step)
            else {
                move(x, y, true)
                play("landing", true)
            }
        }
        frame = requestAnimationFrame(step)
    }

    function squash() {
        if (motion) pet.animate([
            { transform: "scale(1)" }, { transform: "scale(1.04,.88)" },
            { transform: "scale(.97,1.04)" }, { transform: "scale(1)" },
        ], { duration: 265, easing: "ease-out" })
    }
    pet.style.transformOrigin = "50% 100%"

    function respond([clip, line]: TouchScene, x: number, pat = false) {
        const now = performance.now()
        if (motion) {
            const angle = (x - .5) * (pat ? 9 : -8)
            feedback?.cancel()
            feedback = pet.animate([
                { rotate: "0deg", scale: "1" },
                { rotate: angle+"deg", scale: pat ? "1.02 .95" : "1.01 .98", offset: .28 },
                { rotate: -angle*.28+"deg", scale: "1 1.01", offset: .7 },
                { rotate: "0deg", scale: "1" },
            ], { duration: pat ? 480 : 230, easing: "ease-out" })
        }
        if (manual || now < reminderUntil) return
        // Give instant feedback on each tap, but decode only the newest
        // reaction in a burst and never restart a currently playing clip.
        clearTimeout(touchTimer)
        if (action === clip) return
        const start = () => {
            if (!visible || manual || action === "drag" || action === "flight") return
            lastClipAt = performance.now()
            play(clip, true)
            say(line)
        }
        const delay = lastClipAt + 400 - now
        if (delay > 0) touchTimer = window.setTimeout(start, delay)
        else start()
    }

    function localPoint(e: PointerEvent) {
        const box = host.getBoundingClientRect()
        return [(e.clientX-box.left)/box.width, (e.clientY-box.top)/box.height] as const
    }
    host.addEventListener("pointermove", e => {
        if (activePointer !== undefined || e.buttons || e.pointerType !== "mouse" || !e.isPrimary ||
            action === "drag" || action === "flight" || manual) return
        const [x,y] = localPoint(e)
        const scene = touch.stroke(x, y, performance.now())
        if (scene) respond(scene, x, true)
    })
    host.onpointerleave = touch.leave
    host.onpointerdown = e => {
        touch.leave()
        if (activePointer !== undefined || e.button !== 0 || !e.isPrimary) return
        activePointer = e.pointerId
        const [x,y] = localPoint(e)
        const trail = [e]
        host.setPointerCapture(e.pointerId)
        const originX = left, originY = top
        // Grabbing the pet mid-flight stops it at the point of contact.
        const caught = action === "drag" || action === "flight"
        if (caught) cancelAnimationFrame(frame)
        let dragged = false
        host.onpointermove = event => {
            if (activePointer !== event.pointerId) return
            const dx = event.screenX - e.screenX, dy = event.screenY - e.screenY
            if (!dragged && Math.abs(dx) + Math.abs(dy) > 4) {
                dragged = true
                cancelAnimationFrame(frame)
                clearTimeout(touchTimer)
                feedback?.cancel()
                touch.reset()
                play("drag")
                if (motion) pet.animate([{ rotate: "0deg" }, { rotate: "6deg" }, { rotate: "0deg" }], 350)
                action = "drag"
            }
            if (dragged) {
                trail.push(event)
                while (trail.length > 1 && event.timeStamp - trail[0]!.timeStamp > 150) trail.shift()
                move(originX + dx, originY + dy)
            }
        }
        const finish = (event: PointerEvent) => {
            if (event.pointerId !== activePointer) return
            activePointer = undefined
            host.onpointermove = null
            host.onpointerup = host.onpointercancel = host.onlostpointercapture = null
            if (!visible) return
            if (!dragged) {
                if (caught) {
                    move(left, top, true)
                    action = ""
                    idle()
                    return
                }
                if (event.type !== "pointerup" || event.button !== 0) return
                respond(touch.tap(x, y, performance.now(), () => {
                    const scenes = daypart().click
                    return scenes[click++ % scenes.length]!
                }), x)
            }
            else if (motion && event.type === "pointerup") {
                const last = trail[trail.length - 1]!
                const start = trail.reduce((a, b) => Math.abs(last.timeStamp - b.timeStamp - 75) <
                    Math.abs(last.timeStamp - a.timeStamp - 75) ? b : a)
                const dx = last.screenX - start.screenX, dy = last.screenY - start.screenY
                const boost = event.timeStamp - last.timeStamp > 120 ? 0 :
                    Math.min(1450 / Math.max(15, last.timeStamp - start.timeStamp), 3600 / Math.max(1, Math.hypot(dx, dy)))
                if (Math.hypot(dx,dy) * boost < 450 || event.timeStamp-last.timeStamp > 85) {
                    move(left,top,true)
                    action = ""
                    idle()
                } else toss(dx * boost, dy * boost)
            } else { move(left,top,true); action = ""; idle() }
        }
        host.onpointerup = host.onpointercancel = host.onlostpointercapture = finish
    }

    function setMood(next: string) {
        const previous = mood
        mood = next
        if (visible && !action && mood === "rest" && previous !== mood) play("14", true)
        else idle()
    }
    function remind() {
        const [clip, line] = daypart().reminder
        reminderUntil = performance.now() + 12000
        react(clip)
        say(line, 12000)
    }
    setInterval(idle, 1000)
    return { host, shadow, show, hide, move, resize, react, say, setMood, remind,
        fit() { if (visible) { move(left,top); player.resize() } } }
}
