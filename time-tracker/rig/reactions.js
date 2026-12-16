// All distances are in the 500 x 410 model plane. Only motion within
// the crown counts as a stroke. A press always belongs to the drag driver.
export function createReactions(){
    let now=0, start=-10, lastHover=-10, heat=0, part="", side=1, stage=0
    let gx=0, gy=0, pressed=false, pulse=0, strokeUntil=-1
    let extreme, direction=0, turns=[]
    const state={look:0, vertical:0, blink:0, wink:0, blush:0, mood:0, tilt:0, dip:0,
        armL:0, armR:0, wingL:0, wingR:0, tail:0, lean:0, pet:0}
    const limit=x=>Math.min(1,Math.max(-1,x))
    function clearStroke(){
        extreme=undefined
        direction=0
        turns=[]
    }
    function stop(){
        clearStroke()
        pressed=false
        strokeUntil=lastHover=start=-10
        heat=pulse=stage=0
        part=""
    }
    function input(e){
        if(e.kind==="leave"){
            clearStroke()
            lastHover=-10
            strokeUntil=Math.min(now+.12,strokeUntil)
            return
        }
        if(e.kind==="cancel"){pressed=false;pulse=0;clearStroke();return}
        gx=limit((e.x-250)/115)
        gy=limit((e.y-185)/120)
        lastHover=now
        if(e.kind==="hover"){
            if(e.part!=="head" || e.y>159 || pressed){clearStroke();return}
            if(extreme===undefined) extreme=e.x
            if(direction*(e.x-extreme)>0) extreme=e.x
            const delta=e.x-extreme
            if(Math.abs(delta)<26)return
            turns=turns.filter(t=>now-t<.9)
            if(direction)turns.push(now)
            direction=Math.sign(delta)
            extreme=e.x
            if(turns.length>=2 || strokeUntil>now){
                strokeUntil=now+.35
                heat=stage=0
                start=-10
            }
            return
        }
        clearStroke()
        if(!e.part)return
        side=e.side||1
        part=e.part
        strokeUntil=-1
        if(e.kind==="down"){pressed=true;return}
        if(e.kind!=="tap")return
        pressed=false
        heat=Math.min(4,heat+1)
        stage=heat>=2.5?3:heat>=1.5?2:1
        pulse=Math.min(1.5,pulse+.95)
        start=now
    }
    function step(dt){
        now+=dt
        heat*=Math.pow(.5,dt)
        pulse*=Math.exp(-dt*11)
        const age=now-start
        if(extreme!==undefined && now-lastHover>.35)clearStroke()
        const stroke=strokeUntil>now
        const annoyed=stage===3 && age<1.15
        const peek=stage===3 && age>=1.15 && age<1.95
        const shy=stage===2 && age<1.2
        const first=stage===1 && age<.67
        const horn=part==="horn" && (first||shy)
        const pat=part==="head" && first
        const tail=part==="tail" && first
        const flap=part==="wing" && first
        const recoil=(pressed ? 0.35:0)+pulse
        const gaze=now-lastHover<1.45||pressed
        const blend=(key,target,rate=12)=>state[key]+=(target-state[key])*(1-Math.exp(-rate*dt))
        const wave=Math.sin(now*7)
        const avoid=annoyed||shy
        const glance=peek?side:avoid?-side:gaze?gx:0
        blend("look",glance,22)
        blend("vertical",peek?-.8:shy ? 0.8:annoyed?-.3:gaze?gy:0,16)
        blend("mood",annoyed?1:horn ? 0.45:peek ? 0.25:0)
        blend("pet",stroke?1:0,stroke?10:5)
        blend("blush",stroke||shy?1:annoyed ? 0.52:pat ? 0.4:0,stroke||shy?6:3)
        blend("blink",stroke ? 0.99:pat ? 0.95:shy&&age<.12?1:annoyed ? 0.10:Math.min(.55,recoil*.4),30)
        blend("wink",part==="cheek" && first && age<.16 ? side*.95 : 0,32)
        blend("dip",stroke?5+3*wave:pat?9:horn?-5:shy?8:annoyed?5:peek?2:recoil*4)
        blend("tilt",stroke?gx*.12+wave*.047:pat?side*.08:
            side*(-.12*recoil-(horn ? 0.12:avoid ? 0.11:0)+(peek ? 0.085:0))+glance*.04)
        blend("lean",stroke?gx*5:-side*(recoil*8+(avoid?6:0)),18)
        for(const sign of [-1,1]){
            const near=side===sign
            const guard=horn&&near
            const block=annoyed||peek&&near
            const angle=guard?3.7:block?(peek?2.33:near?2.99:2.79):
                stroke ? 0.60+wave*.085:shy ? 0.56:pat ? 0.38:near?recoil*.52:0
            blend(sign<0?"armL":"armR",angle,guard||block?14:10)
            const twitch=flap&&near ? 0.36*Math.sin(age*23)*Math.exp(-age*4):0
            blend(sign<0?"wingL":"wingR",twitch+(annoyed?-.32:stroke ? 0.16:horn?-.2:0),28)
        }
        blend("tail",tail?-.63:stroke ? 0.38*wave:annoyed ? 0.45*Math.sin(now*14):shy?-.27:0,18)
        return state
    }
    return {input,step,stop}
}
