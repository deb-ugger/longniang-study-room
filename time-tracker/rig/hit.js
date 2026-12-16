// Pick from the same deformed triangles that were submitted to WebGL.
// Read each texture's alpha only once; the GPU never needs to synchronise.
export function rigPickMask(image) {
    const surface=document.createElement("canvas")
    const width=surface.width=image.naturalWidth
    const height=surface.height=image.naturalHeight
    const channel=surface.getContext("2d")
    channel.drawImage(image,0,0)
    const pixels=channel.getImageData(0,0,width,height).data
    const alpha=new Uint8Array(width*height)
    for(let i=0;i<alpha.length;i++)alpha[i]=pixels[4*i+3]
    return {alpha,width,height}
}

function rigPickRegion(part,side,u,v,x){
    if(part==="head"){
        side=u<333?-1:1
        const outer=side*(u-328)
        if(v<283 && outer>Math.max(78,v*.75-20) && outer<Math.min(235,2*v+52))part="horn"
        else if(((outer-88)/48)**2+((v-487)/25)**2<=1)part="cheek"
    }else if(part==="hair")part="head"
    return {part,side:side===-1||side===1?side:(x<250?-1:1)}
}

export function rigPicker(indices,length){
    const layers=[]
    let count=0
    function next(mask,part,side){
        const layer=layers[count]??={points:new Float32Array(length)}
        count++
        layer.mask=mask
        layer.part=part
        layer.side=side
        return layer

    }
    function hit(x,y){
        if(!(x>=0&&x<500&&y>=0&&y<410))return null
        for(let n=count-1;n>=0;n--){
            const {mask,part,side,points:p}=layers[n]
            const bounds=layers[n]
            if(!part||x<bounds.left||x>bounds.right||y<bounds.top||y>bounds.bottom)continue
            for(let k=indices.length-3;k>=0;k-=3){
                const a=indices[k]*4,b=indices[k+1]*4,c=indices[k+2]*4
                const dx=x-p[a],dy=y-p[a+1]
                const bx=p[b]-p[a],by=p[b+1]-p[a+1]
                const cx=p[c]-p[a],cy=p[c+1]-p[a+1]
                const det=bx*cy-by*cx
                if(Math.abs(det)<1e-7)continue
                const s=(dx*cy-dy*cx)/det,t=(bx*dy-by*dx)/det
                if(s<0||t<0||s+t>1)continue
                const u=((1-s-t)*p[a+2]+s*p[b+2]+t*p[c+2])*mask.width
                const v=((1-s-t)*p[a+3]+s*p[b+3]+t*p[c+3])*mask.height
                if(mask.alpha[Math.floor(v)*mask.width+Math.floor(u)]>=48)
                    return rigPickRegion(part,side,u,v,x)
            }
        }
        return null
    }
    return {next,hit,reset(){count=0}}
}
