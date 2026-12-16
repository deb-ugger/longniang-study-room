export type TouchScene = readonly [clip: string, line: string]

// The video has a single silhouette. Work in normalized, untransformed
// coordinates so a head tilt or DPI change can't produce a false stroke.
export function createTouch() {
    let lastTap = -Infinity
    let heat = 0
    let started = 0
    let side = 0
    let crossings = 0
    let lastPat = -Infinity

    function leave() {
        side = crossings = 0
    }

    function reset() {
        leave()
        heat = 0
        lastTap = lastPat = -Infinity
    }

    function stroke(x: number, y: number, now: number): TouchScene | undefined {
        if (y < .07 || y > .37 || x < .2 || x > .8) {
            leave()
            return
        }
        if (now - started > 900) leave()
        const direction = x < .38 ? -1 : x > .62 ? 1 : 0
        if (!direction || side === direction) return
        if (!side) started = now
        else crossings++
        side = direction
        if (crossings < 3 || now - lastPat < 2200) return
        leave()
        lastPat = now
        const soothed = heat >= 1.5 && now - lastTap < 3500
        heat = 0
        return soothed ? ["08", "好啦，原谅你了。"] : ["idle06", "唔……再摸两下。"]
    }

    function tap(x: number, y: number, now: number, greeting: () => TouchScene): TouchScene {
        heat = Math.min(4, 1 + heat * 2 ** ((lastTap - now) / 1000))
        lastTap = now
        if (heat >= 2.5) return ["13", "再戳，尾巴可要拍你啦！"]
        if (heat >= 1.5) return ["09", "喂，怎么又戳我！"]
        if (y < .26 && Math.abs(x - .5) > .1) return ["05", "小心，龙角会勾住袖子。"]
        if (y < .33) return ["08", "嗯？想摸摸头？"]
        if (y > .69 && x > .7) return ["tail", "尾巴自己动的，真的。"]
        if (x < .25 || x > .75) return ["stretch", "翅膀这里很痒的！"]
        if (y < .53 && x < .44) return ["08", "脸都被你戳歪啦。"]
        if (y < .53 && x > .56) return ["20", "这一边也要戳呀？"]
        return greeting()
    }
    return { leave, reset, stroke, tap }
}
