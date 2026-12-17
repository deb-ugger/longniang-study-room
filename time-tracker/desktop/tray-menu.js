const list = document.querySelector("main")
let current
window.studio.listen((event, {token, items}) => {
    if (event !== "tray") return
    current = token
    list.replaceChildren(...items.map((item, index) => {
        if (item.type === "separator") return document.createElement("hr")
        const row = document.createElement(item.action ? "button" : "div")
        row.textContent = item.label
        if (item.action) {
            row.disabled = item.enabled === false
            row.onclick = () => window.studio.send(token, index)
            if (item.type === "checkbox") {
                row.setAttribute("role","switch")
                row.setAttribute("aria-checked",String(item.checked))
            }
        }
        return row
    }))
    list.scrollTop = 0
})
window.addEventListener("keydown", e => {
    if (e.key === "Escape") window.studio.send(current,-1)
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return
    e.preventDefault()
    const actions = [...list.querySelectorAll("button:enabled")]
    const i = actions.indexOf(document.activeElement)
    const next = e.key === "ArrowDown" ? i+1 : i<1 ? actions.length-1 : i-1
    actions[next % actions.length]?.focus()
})
