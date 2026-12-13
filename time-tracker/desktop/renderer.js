import { createDragon, expressions, extras } from "../dist_study_data/renderer/engine.js"

const bridge = window.dragonHost
let areas = []
let size = 180
let visible = false
const dragon = createDragon({
    areas: () => areas,
    position: bridge.move,
    source: key => new URL("../dist_prod/static/images/" + key + ".webm", location.href).href,
})
dragon.host.addEventListener("pointerdown",()=>bridge.menu(null))
dragon.host.oncontextmenu = event => {
    event.preventDefault()
    bridge.menu({ 表情: expressions, 新动作: extras },{x:event.screenX,y:event.screenY})
}
bridge.listen((command, value) => {
    switch (command) {
        case "layout":
            areas = value.areas
            size = value.size
            dragon.resize(size)
            dragon.setMood(value.mood)
            if (value.visible) {
                if (!visible) dragon.show(value.position.x, value.position.y)
                dragon.fit()
            } else dragon.hide()
            visible = value.visible
            break
        case "size":
            size = value
            dragon.resize(size)
            break
        case "display":
            dragon.move(value.x+value.width-size-Math.ceil(size/8)-24, value.y+value.height-size, true)
            break
        case "move": dragon.move(value.x,value.y,true); break
        case "menu": bridge.menu({ 表情: expressions, 新动作: extras }); break
        case "mood": dragon.setMood(value); break
        case "say": dragon.say(value); break
        case "remind": dragon.remind(); break
        case "react": dragon.react(value); break
    }
})
bridge.ready()
