type Scene = readonly [clip: string, line: string]
type Period = {
    start: number
    hello: Scene
    click: Scene[]
    idle: string[]
    study: string[]
    reminder: Scene
}

const periods: Period[] = [
    {
        start: 6,
        hello: ["stretch", "早呀，先跟我伸个懒腰。"],
        click: [["01", "醒透了没？我还有点困。"], ["idle03", "书翻好了，第一行归你。"]],
        idle: ["stretch", "01", "idle03"], study: ["idle03", "coding"],
        reminder: ["knock", "早上这会儿，先把第一小节看完吧。"],
    },
    {
        start: 9,
        hello: ["01", "上午好，今天从哪一页接着看？"],
        click: [["coding", "借我看看你刚写的那几行。"], ["05", "这题你先来，我忍住不抢答。"]],
        idle: ["idle03", "coding", "bubbles"], study: ["coding", "work04", "idle03"],
        reminder: ["tail", "尾巴敲两下。刚才那道题还等着呢。"],
    },
    {
        start: 12,
        hello: ["idle04", "午饭吃了没？抱枕分你一半。"],
        click: [["14", "我就眯一小会儿……"], ["cat", "喵。午睡的位置给我留一个。"]],
        idle: ["idle04", "cat", "14"], study: ["idle03", "stretch"],
        reminder: ["09", "午休就好好歇会儿，别越刷越累。"],
    },
    {
        start: 14,
        hello: ["bubbles", "下午好。喝口水，咱们接着来。"],
        click: [["stretch", "肩膀放松，跟我抻一下。"], ["cat", "摸两下猫，再回来写。"]],
        idle: ["bubbles", "stretch", "cat"], study: ["coding", "stretch", "idle03"],
        reminder: ["knock", "下午容易犯困，起来走两步再学？"],
    },
    {
        start: 18,
        hello: ["idle03", "晚上好，今晚想收个什么尾？"],
        click: [["08", "辛苦啦，过来靠一会儿。"], ["20", "今天哪怕只弄懂一点，也算数。"]],
        idle: ["idle06", "cat", "idle03"], study: ["work04", "idle03", "coding"],
        reminder: ["13", "再往下刷，今晚那点时间就溜走啦。"],
    },
    {
        start: 23,
        hello: ["14", "这么晚啦，给明天留个书签吧。"],
        click: [["idle04", "被窝已经替你暖好了。"], ["idle06", "尾巴都卷好了，你还不睡呀？"]],
        idle: ["14", "idle04", "idle06"], study: ["idle03", "work04"],
        reminder: ["14", "夜深了，关掉视频让眼睛歇歇吧。"],
    },
]

export function daypart(hour = new Date().getHours()): Period {
    for (let i = periods.length - 1; i >= 0; i--) {
        if (hour >= periods[i]!.start) return periods[i]!
    }
    return periods[periods.length - 1]!
}
