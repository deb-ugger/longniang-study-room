// Pointer coordinates and velocities are CSS pixels, independent of the canvas backing store.
export function setupMotion(canvas, pose) {
    const controller = new AbortController()
    const options = { signal: controller.signal }
    const oldTouchAction = canvas.style.touchAction
    canvas.style.touchAction = 'none'
    let x = 0, y = 0, offsetX = 0, offsetY = 0
    let left, right, top, floor
    let pointer = null, flight = null, frame = 0, placed = false
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

    function measure() {
        const rect = canvas.getBoundingClientRect()
        x = rect.left + rect.width / 2
        y = rect.top + rect.height / 2
        left = Math.min(innerWidth / 2, rect.width / 2)
        right = innerWidth - left
        top = Math.min(innerHeight / 2, rect.height / 2)
        floor = Math.max(top, innerHeight - rect.height * (373 - 205) / 410)
    }

    function move(cx, cy) {
        const nx = clamp(cx, left, right)
        const ny = clamp(cy, top, floor)
        offsetX += nx - x
        offsetY += ny - y
        x = nx
        y = ny
        canvas.style.translate = offsetX + 'px ' + offsetY + 'px'
        placed = true
    }

    function animate(now) {
        frame = 0
        const f = flight
        const dt = clamp((now - f.last) / 1000, 0, 0.05)
        f.last = now
        f.elapsed += dt
        const t = Math.min(1, f.elapsed / f.duration)
        // A short launch arc blends into a glide with zero vertical speed at touchdown.
        const ny = f.startY + (floor - f.startY) * t * t * (3 - 2 * t)
            - f.lift * t * (1 - t) ** 2
        const prevY = y
        move(x + f.vx * dt, ny)
        if ((x === left && f.vx < 0) || (x === right && f.vx > 0)) f.vx *= -0.55
        f.vx *= Math.exp(-1.65 * dt)
        if (t === 1) {
            flight = null
            pose({ drag: false, fly: false, vx: 0, vy: 0, land: true })
            return
        }
        pose({ drag: false, fly: true, vx: f.vx, vy: dt ? (y - prevY) / dt : 0, land: false })
        frame = requestAnimationFrame(animate)
    }

    function launch(vx, vy) {
        const duration = clamp(1.65 + (floor - y) / 520 - vy / 3200, 1.55, 3.6)
        const height = Math.min(y - top, clamp(-vy * 0.19, 65, 320))
        // The launch term peaks at t=1/3, with a value of 4/27.
        flight = { vx: clamp(vx, -2400, 2400), startY: y, lift: height * 27 / 4,
            duration, elapsed: 0, last: performance.now() }
        frame = requestAnimationFrame(animate)
    }

    function down(e) {
        if (pointer || !e.isPrimary || e.button !== 0) return
        canvas.setPointerCapture(e.pointerId)
        measure()
        pointer = { id: e.pointerId, startX: e.clientX, startY: e.clientY,
            dx: x - e.clientX, dy: y - e.clientY, dragging: false, trail: [] }
        sample(pointer, e)
    }

    function sample(p, e) {
        const trail = p.trail
        trail.push({ x: e.clientX, y: e.clientY, time: e.timeStamp })
        while (trail.length > 1 && trail[0].time < e.timeStamp - 95) trail.shift()
        const first = trail[0]
        const dt = Math.max(16, e.timeStamp - first.time) / 1000
        return { vx: (e.clientX - first.x) / dt, vy: (e.clientY - first.y) / dt }
    }

    function drag(e) {
        const p = pointer
        if (!p || e.pointerId !== p.id) return
        const speed = sample(p, e)
        if (!p.dragging) {
            if (Math.hypot(e.clientX - p.startX, e.clientY - p.startY) < 5) return
            p.dragging = true
            cancelAnimationFrame(frame)
            flight = null
        }
        move(e.clientX + p.dx, e.clientY + p.dy)
        pose({ drag: true, fly: false, ...speed, land: false })
    }

    function release(e) {
        const p = pointer
        if (!p || e.pointerId !== p.id) return
        pointer = null
        if (!p.dragging) {
            if (e.type === 'pointerup') pose({ click: true })
            return
        }
        if (e.type === 'pointerup') {
            move(e.clientX + p.dx, e.clientY + p.dy)
            const { vx, vy } = sample(p, e)
            if (Math.hypot(vx, vy) >= 350) return launch(vx, vy)
        }
        pose({ drag: false, fly: false, vx: 0, vy: 0, land: false })
    }

    function resize() {
        if (!placed && !pointer) return
        measure()
        move(x, y)
        if (flight) {
            cancelAnimationFrame(frame)
            launch(flight.vx, 0)
        }
    }

    canvas.addEventListener('pointerdown', down, options)
    canvas.addEventListener('pointermove', drag, options)
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        canvas.addEventListener(event, release, options)
    }
    window.addEventListener('resize', resize, options)
    return () => {
        controller.abort()
        cancelAnimationFrame(frame)
        canvas.style.touchAction = oldTouchAction
    }
}
