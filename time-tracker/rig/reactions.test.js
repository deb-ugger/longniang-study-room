import test from "node:test"
import assert from "node:assert/strict"
import {createReactions} from "./reactions.js"

function actor(){
    const {step,input,stop}=createReactions()
    function run(seconds){
        for(let i=0;i<Math.round(seconds*240);i++)step(1/240)
        return {...step(0)}
    }
    const tap=(part="cheek",side=-1)=>input({kind:"tap",part,side,x:250+side*36,y:204})
    const stroke=()=>{
        for(const x of [210,290,210,290]){
            input({kind:"hover",part:"head",x,y:110})
            run(.08)
        }
    }
    return {run,tap,stroke,input,stop}
}

test("cheek presses mirror the wink and recoil",()=>{
    for(const side of [-1,1]){
        const a=actor()
        a.tap("cheek",side)
        const s=a.run(.1)
        assert.ok(s.wink*side>.8 && s.lean*side<0)
    }
})
test("horn and wing reactions stay on the touched side",()=>{
    const a=actor()
    a.tap("horn",1)
    assert.ok(a.run(.35).armR>3)
    assert.ok(a.run(0).armL<.1)
    const b=actor()
    b.tap("wing",-1)
    const s=b.run(.1)
    assert.ok(s.wingL>.1 && s.wingR===0)
})
test("repeated taps raise hands, then peek before resuming idle",()=>{
    const a=actor()
    a.tap()
    a.run(.18)
    a.tap()
    assert.ok(a.run(.18).blush>.5)
    a.tap()
    const s=a.run(.4)
    assert.ok(s.mood>.9 && s.armL>2 && s.armR>2)
    const peek=a.run(1)
    assert.ok(peek.armL>2 && peek.armR<.3 && peek.look<-.7)
    assert.ok(a.run(1.2).armL<.01)
})
test("a single pass is ignored, stroking soothes, dragging clears heat",()=>{
    const a=actor()
    for(let i=0;i<5;i++){a.tap();a.run(.18)}
    for(const x of [220,280])a.input({kind:"hover",part:"head",x,y:110})
    assert.equal(a.run(.1).pet,0)
    a.stroke()
    const s=a.run(.2)
    assert.ok(s.pet>.9 && s.mood<.05)
    a.stop()
    a.run(1)
    a.tap()
    assert.ok(a.run(.18).wink<-.3)
})
