import {createMesh} from "./mesh.js"
import {setupMotion} from "./motion.js"

const canvas=document.querySelector("canvas")
const {clear,draw}=await createMesh(canvas).catch(error=>{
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
let blush=0, look=0, shyBlink=0, nextBlink=2.1
let pose={}, time=0, lastTap=-10, landing=-10, lastInput=0, demo=-10
let tilt=0, nod=0, flow=0, spread=0, tip=0, tap=0, dip=0
const angles=new Float32Array(6)
function receive(event){
    if(event.click){
        if(time-lastTap>.9){
            lastTap=time
            nextBlink=time+3.6
        }
        return
    }
    if(event.land)landing=time
    pose=event
    lastInput=time
}
if(window.rigHost) window.rigHost.onPose(receive)
else{
    document.body.className="web"
    setupMotion(canvas,receive)
    window.addEventListener("keydown",e=>{
        if(e.code==="Space"&&!e.repeat)demo=time
    })
}

function step(dt){
    time+=dt
    const since=time-lastTap
    // Ease from the previous pose when tapped again, letting the blush fade last.
    if(time>nextBlink+.2)nextBlink=time+3.5
    const smooth=(value,target,rate)=>value+(target-value)*(1-Math.exp(-rate*dt))
    tap=smooth(tap,since>.12 && since<1.05 ? 1 : 0,7)
    blush=smooth(blush,since>.16 && since<1.4 ? 1 : 0,since<1.4?6:3)
    look=smooth(look,since>.12 && since<.97 ? 1 : 0,14)
    shyBlink=ease((since-.035)/.095)*ease((.29-since)/.16)
    const t=time-landing
    dip=sin(Math.min(Math.PI,t*12))*Math.exp(-t*4)
    const force=Math.exp(-Math.max(0,time-lastInput-.04)*9)
    const velocity=Math.tanh((pose.vx||0)*force/850)
    const falling=Math.tanh((pose.vy||0)*force/850)
    spread=flight(pose.fly||time-demo<2.1?1:0,80,16,dt)
    tilt=lean(-velocity*.145+tap*.035,88,14,dt)
    nod=neck(tilt*.7+tap*.064+.017*sin(time*1.8),120,14,dt)
    flow=hair(-velocity*21+tilt*24+4*sin(time*2.3),60,9,dt)
    tip=swing(spread*sin(time*10.5),130,12,dt)
    let angle=.22*sin(time*2.7)+velocity*.42-falling*.22-tap*.35
    for(let i=0;i<6;i++){
        angles[i]=tail[i](angle,240,25,dt)
        angle=angles[i]
    }
}

function paint(){
    clear()
    const breath=sin(time*2.5)*2.1
    const lift=time-demo<2.45?12*sin(Math.PI*(time-demo)/2.45):0
    const y=224+breath+dip*14-lift-tap*3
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
    })
    for(const side of [-1,1]){
        const anchor=root(side*47,-8)
        const wing=pivot(...anchor,side*(.05+.055*sin(time*2.5)-spread*.64+tip*.48))
        draw([26,727,585,357],(u,v)=>{
            const length=(u-.25)*(168+spread*34)
            const bend=ease((u-.35)/.65)
            return wing(side*length,(v-.128)*(96+spread*24)+bend*tip*28+v*spread*8*sin(time*10.5-2*u))
        })
    }
    // The locks and hem lag behind the torso. Keep shoes planted during breathing.
    draw(null,(u,v)=>root((u-.5)*250+v*v*flow, -116+v*256+sin(time*2.8+u*5)*v*v*4))
    draw([632,67,604,524],(u,v)=>{
        const foot=ease((v-.58)/.38)
        const skirt=ease(Math.abs(u-.5)*3)*ease(v)
        const arm=ease((u-.55)*4)*ease(v*5)*ease((.65-v)*6)
        return [250+(x-250)*(1-foot)+(u-.5)*226+flow*skirt*.34+arm*tap*6,
            y-30+(373-lift-y+30)*v/.98+skirt*2*sin(time*2.3+u*5)-arm*12*tap]
    })
    const head=pivot(x-5*tap,y-4+tap*11,nod)
    const blink=Math.max(ease(1-Math.abs(time-nextBlink)/.12),shyBlink)
    draw([24,20,608,602],(u,v)=>head((u-.5)*234+ease((v-.72)*4)*flow*.22,(v-.85)*223),blink,blush,look)
}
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
