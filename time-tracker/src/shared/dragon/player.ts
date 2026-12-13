// Two persistent decoders. Keep the displayed frame until the next clip paints.
export const sizes = [100, 120, 134, 150, 160, 180, 200, 225, 240, 270, 300, 320, 375, 400, 450, 512]
const wide = new Set(["move03left", "move03right", "landing", "18", "idle03", "idle04", "20"])

export function createPlayer(stage: HTMLElement, source: (key: string) => string, ended: () => void) {
    const videos = Array.from({ length: 2 }, () => {
        const video = document.createElement("video")
        video.muted = true
        video.playsInline = true
        video.disablePictureInPicture = true
        video.preload = "auto"
        video.style.cssText = "position:absolute;top:0;height:100%;object-fit:contain;pointer-events:none;opacity:0"
        stage.append(video)
        return video
    })
    let front: HTMLVideoElement | undefined
    let pending: HTMLVideoElement | undefined
    let serial = 0
    let timer = 0
    let active = ""
    let once = false
    let rate = 1
    let failed = false

    function key(name: string) {
        const pixels = Math.ceil(stage.offsetWidth * devicePixelRatio)
        const width = sizes.find(s => s >= pixels) ?? 512
        return width === 512 ? name : width + "-" + name
    }

    function prepare(video: HTMLVideoElement, name: string) {
        const id = key(name)
        if (video.dataset.key === id) return
        video.dataset.key = id
        video.style.width = wide.has(name) ? "125%" : "100%"
        video.style.left = wide.has(name) ? "-12.5%" : "0"
        video.src = source(id)
        video.load()
    }

    function play(name: string, temporary = false, speed = 1, resume = 0) {
        if (!temporary && active === name && (pending ?? front)?.dataset.key === key(name) && !failed) return
        const request = ++serial
        clearTimeout(timer)
        active = name
        once = temporary
        rate = speed
        failed = false
        const video = videos.find(v => v !== front)!
        pending = video
        video.onended = video.onerror = null
        video.pause()
        prepare(video, name)
        video.loop = !temporary
        video.playbackRate = speed
        video.currentTime = resume
        const fail = () => {
            if (request !== serial || failed) return
            clearTimeout(timer)
            failed = true
            pending = undefined
            video.pause()
            delete video.dataset.key
            if (temporary) ended()
        }
        video.onerror = fail
        timer = window.setTimeout(fail, 5000)
        video.onended = () => {
            if (request === serial) ended()
        }
        video.requestVideoFrameCallback(() => {
            if (request !== serial || failed) return
            clearTimeout(timer)
            const old = front
            front = video
            pending = undefined
            video.style.opacity = "1"
            if (old) {
                old.style.opacity = "0"
                old.pause()
                old.onerror = old.onended = null
            }
            const back = videos.find(v => v !== video)!
            prepare(back, temporary ? "idle" : "drag")
        })
        void video.play().catch(fail)
    }

    function resize() {
        const clip = pending ?? front
        if (clip && active && clip.dataset.key !== key(active)) play(active, once, rate, clip.currentTime)
    }

    function stop() {
        serial++
        clearTimeout(timer)
        for (const video of videos) {
            video.pause()
            video.style.opacity = "0"
            video.removeAttribute("src")
            delete video.dataset.key
            video.load()
        }
        active = ""
        front = pending = undefined
    }

    function progress() {
        if (failed) return 1
        if (pending || !front) return 0
        if (front.ended) return 1
        return front.duration ? Math.min(.9999, front.currentTime / front.duration) : 0
    }

    return { play, resize, stop, progress }
}
