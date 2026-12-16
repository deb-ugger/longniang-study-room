import {createReactions} from "./reactions.js"
import {createMesh} from "./mesh.js"
import {setupMotion} from "./motion.js"

const canvas=document.querySelector("canvas")
const {clear,draw,hit}=await createMesh(canvas).catch(error=>{
    document.body.textContent = "龙娘预览加载失败，请确认已开启硬件加速。"
    console.error(error)
    throw error
})
const {sin,cos}=Math
const clamp=x=>Math.max(0,Math.min(1,x))
function ease(x){x=clamp(x);return x*x*(3-2*x)}
function joint(){
    let value=0, velocity=0
    return (goal,k,d,dt)=>{
        velocity+=((goal-value)*k-d*velocity)*dt
        value+=velocity*dt
        return value
    }
}
function pivot(x,y,angle){
    const c=cos(angle),s=sin(angle)
    return (dx,dy)=>[x+dx*c-dy*s,y+dx*s+dy*c]
}

const lean=joint(), neck=joint(), hair=joint(), flight=joint(), swing=joint()
const tail=Array.from({length:6},joint)
const reactions=createReactions()
let expression=reactions.step(0), nextBlink=2.1
let pose={}, time=0, landing=-10, lastInput=0, demo=-10
let tilt=0, nod=0, flow=0, spread=0, tip=0, dip=0
const angles=new Float32Array(6)
function receive(event){
    if(event.kind){
        if(event.kind==="tap" && Math.abs(nextBlink-time)>.14)nextBlink=time+3.6
        reactions.input(event)
        return
    }
    if(event.drag || event.fly)reactions.stop()
    if(event.land)landing=time
    pose=event
    lastInput=time
}
if(window.rigHost){
    window.rigHost.setHitTest(hit)
    window.rigHost.onPose(receive)
}
else{
    document.body.className="web"
    setupMotion(canvas,receive,hit)
    window.addEventListener("keydown",e=>{
        if(e.code==="Space"&&!e.repeat)demo=time
    })
}

function step(dt){
    time+=dt
    if(time>nextBlink+.2)nextBlink=time+3.5
    expression=reactions.step(dt)
    const t=time-landing
    dip=sin(Math.min(Math.PI,t*12))*Math.exp(-t*4)
    const force=Math.exp(-Math.max(0,time-lastInput-.04)*9)
    const velocity=Math.tanh((pose.vx||0)*force/850)
    const falling=Math.tanh((pose.vy||0)*force/850)
    spread=flight(pose.fly||time-demo<2.1?1:0,80,16,dt)
    tilt=lean(-velocity*.145+expression.lean*.004,88,14,dt)
    nod=neck(tilt*.7+expression.tilt+.017*sin(time*1.8),120,14,dt)
    flow=hair(-velocity*21+tilt*24+4*sin(time*2.3),60,9,dt)
    tip=swing(spread*sin(time*10.5),130,12,dt)
    let angle=.22*sin(time*2.7)+velocity*.42-falling*.22+expression.tail
    for(let i=0;i<6;i++){
        angles[i]=tail[i](angle,240,25,dt)
        angle=angles[i]
    }
}

function paint(){
    clear()
    const breath=sin(time*2.5)*2.1
    const lift=time-demo<2.45?12*sin(Math.PI*(time-demo)/2.45):0
    const y=224+breath+dip*14-lift+expression.dip*.38
    const x=250+tilt*80
    const root=pivot(x,y,tilt)
    // Tail binds to six connected joints. Interpolate neighbouring rotations
    // along the texture so the scales stay continuous as the tip trails.
    const bones=[]
    let bx=263,by=322-lift,rotation=0
    for(let i=0;i<6;i++){
        rotation+=angles[i]/6
        bones.push(pivot(bx,by,rotation))
        const next=bones[i](24,0)
        bx=next[0]
        by=next[1]
    }
    draw([639,701,597,475],(u,v)=>{
        const n=u*6, i=Math.min(5,Math.floor(n)), f=n-i
        const dy=(v-.64)*111
        const a=bones[i](24*f,dy)
        if(i===5)return a
        const b=bones[i+1](24*(f-1),dy)
        return [a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f]
    },-1,0,0,0,0,"tail")
    for(const side of [-1,1]){
        const anchor=root(side*47,-8)
        const wing=pivot(...anchor,side*(.05+.055*sin(time*2.5)-spread*.64+tip*.48+(side<0?expression.wingL:expression.wingR)*(1-spread)))
        draw([26,727,585,357],(u,v)=>{
            const length=(u-.25)*(168+spread*34)
            const bend=ease((u-.35)/.65)
            return wing(side*length,(v-.128)*(96+spread*24)+bend*tip*28+v*spread*8*sin(time*10.5-2*u))
        },-1,0,0,0,0,"wing",side)
    }
    // The locks and hem lag behind the torso. Keep shoes planted during breathing.
    draw(null,(u,v)=>root((u-.5)*250+v*v*flow, -116+v*256+sin(time*2.8+u*5)*v*v*4),-1,0,0,0,0,"hair")
    draw([96,55,970,803],(u,v)=>{
        const foot=ease((v-.58)/.38)
        const skirt=ease(Math.abs(u-.5)*3)*ease(v)
        return [250+(x-250)*(1-foot)+(u-.5)*226+flow*skirt*.34,
            y-30+(373-lift-y+30)*v/.98+skirt*2*sin(time*2.3+u*5)]
    },-1,0,0,0,0,"body",0,2)

    // Rotate sleeves around their shoulders. When raised the cuffs pass
    // in front of the lower face, without dragging the skirt along.
    const arms=[]
    for(const side of [-1,1]){
        const amount=(side<0?expression.armL:expression.armR)*(1-spread)
        const raised=ease((amount-1.1)/1.4)
        const guarding=ease((amount-3)/.65)
        const angle=side*(-.31+amount*.84+raised*.65+.035*sin(time*2.5)-spread*.94)
        const anchor=root(side*(26+raised*12+guarding*9),-2+raised*23-guarding*14)
        if(raised>0){
            // Keep the upper sleeve attached to the shoulder while the
            // forearm folds up across the face.
            const shoulder=root(side*25,-5)
            const dx=anchor[0]-shoulder[0],dy=anchor[1]-shoulder[1]
            const upper=pivot(...shoulder,Math.atan2(-dx,dy))
            draw([1375,188,278,370],(u,v)=>upper(side*(u-.42)*33*raised,
                (v-.15)*(Math.hypot(dx,dy)+10)),-1,0,0,0,0,"body",side,2)
        }
        const arm=pivot(...anchor,angle)
        const sleeve=()=>draw([1375,188+raised*109,278,530-raised*109],(u,v)=>{
            const along=(v-.13)
            const elbow=ease((v-.3)/.54)
            return arm(side*((u-.45)*44-elbow*4),along*(82-raised*14+guarding*27))
        },-1,0,0,0,0,"body",side,2)
        if(amount>1.6)arms.push(sleeve)
        else sleeve()
    }
    const head=pivot(x+expression.lean,y-4+expression.dip*.7,nod)
    const blink=1-(1-ease(1-Math.abs(time-nextBlink)/.12))*(1-expression.blink)
    draw([24,20,608,602],(u,v)=>head((u-.5)*234+ease((v-.72)*4)*flow*.22,(v-.85)*223),
        blink,expression.blush,expression.look,expression.vertical,expression.mood,"head",0,0,expression.wink)
    for(const sleeve of arms)sleeve()
}
document.addEventListener("visibilitychange",()=>{if(document.hidden)reactions.stop()})
let previous=performance.now(), remainder=0
function animate(now){
    remainder+=Math.max(0,Math.min(.1,(now-previous)/1000))
    previous=now
    while(remainder>=1/240){step(1/240);remainder-=1/240}
    paint()
    requestAnimationFrame(animate)
}
canvas.addEventListener('webglcontextrestored',()=>location.reload())
requestAnimationFrame(animate)
