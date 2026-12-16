import {rigPickMask,rigPicker} from "./hit.js"

// The lids sit behind three locks of hair. Trace each eye separately in
// local face coordinates (2x atlas texels) so no rectangle crosses the bangs.
function lidLayer(gl, program) {
    const layer=document.createElement("canvas")
    layer.width=700
    layer.height=380
    const ctx=layer.getContext("2d")
    function fill(path,paint) {
        ctx.fillStyle=paint
        ctx.fill(new Path2D(path))
    }
    const skin=ctx.createLinearGradient(0,104,0,277)
    skin.addColorStop(0,"#fbe1d4")
    skin.addColorStop(.45,"#fbe5d9")
    skin.addColorStop(.8,"#fce7dd")
    skin.addColorStop(1,"#fbe2d9")
    const eyes=[
        "M76 158 Q109 101 154 100 Q203 100 222 113 Q238 142 270 163 Q294 178 300 217 Q306 264 270 273 Q194 297 130 268 Q89 242 76 158Z",
        "M404 144 Q430 99 465 98 Q518 97 556 105 L609 151 Q602 226 546 267 Q503 288 435 269 Q410 251 414 192 L429 174Z"
    ]
    // Blend into the adjacent cheek and retain the original eyelid crease.
    for(const path of eyes) {
        ctx.filter="blur(10px)"
        fill(path,skin)
        ctx.filter="blur(4px)"
        fill(path,skin)
        ctx.filter="none"
    }
    ctx.strokeStyle="rgba(146,74,87,.36)"
    ctx.lineWidth=3
    ctx.lineCap="round"
    ctx.filter="blur(1.4px)"
    ctx.stroke(new Path2D("M136 138 Q188 113 229 134 M447 134 Q488 111 539 132"))
    ctx.filter="none"
    for(const [path,outline] of [
        ["M38 172 L77 137 Q78 191 130 256 L91 239Z","M81 137 Q77 191 128 255"],
        ["M652 163 L599 127 Q601 189 556 251 L619 222Z","M598 133 Q599 194 558 249"]
    ]) {
        ctx.filter="blur(3px)"
        fill(path,"#e5dff4")
        ctx.filter="none"
        ctx.lineWidth=4
        ctx.strokeStyle="#8b7799"
        ctx.stroke(new Path2D(outline))
    }
    const texture=gl.createTexture()
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D,texture)
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,layer)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.uniform1i(gl.getUniformLocation(program,"lids"),1)
    gl.activeTexture(gl.TEXTURE0)
}

// Coordinates in model space, atlas texels and fixed-size indexed triangles.
export async function createMesh(canvas) {
    const gl = canvas.getContext("webgl2", { alpha:true, premultipliedAlpha:true, antialias:true })
    if (!gl) throw new Error("预览需要 WebGL 2")
    const program = gl.createProgram()
    function shader(type, code) {
        const s = gl.createShader(type)
        gl.shaderSource(s, "#version 300 es\n"+code)
        gl.compileShader(s)
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s))
        gl.attachShader(program,s)
    }
    shader(gl.VERTEX_SHADER,`
        layout(location=0) in vec4 point;
        out vec2 uv;
        void main(){
            gl_Position=vec4(point.x/250.-1.,1.-point.y/205.,0.,1.);
            uv=point.zw;
        }`)
    shader(gl.FRAGMENT_SHADER,`
        precision highp float;
        uniform sampler2D atlas;
        uniform sampler2D lids;
        uniform vec3 face;
        uniform vec3 expression;
        in vec2 uv;
        out vec4 color;
        void main(){
            vec4 c=texture(atlas,uv);
            // Lid curves are local to each eye, below the bangs.
            if(face.x>=0.){
                vec2 p=uv*1254.;
                float side=p.x<333.?-1.:1.;
                // Mirrored eye coordinates, adjusted for the asymmetric fringe.
                float x=(p.x-(333.+side*74.))*side;
                float y=p.y+(side>0.?3.:0.);
                float roof=400.+.0068*x*x;
                float edge=477.-.006*x*x;
                float iris=(1.-smoothstep(27.,41.,abs(x)))*
                    smoothstep(roof+6.,roof+18.,y)*(1.-smoothstep(edge-9.,edge+1.,y));
                // Move the painted catchlight with the pupil, leaving the lashes fixed.
                float pout=clamp(expression.y,0.,1.);
                vec2 gaze=clamp(vec2(face.z,expression.x),-1.,1.)*vec2(8.,6.)*iris;
                // Shift each painted brow towards the bridge, preserving the fringe.
                float brow=(1.-smoothstep(24.,45.,abs(x-11.)))*
                    (1.-smoothstep(12.,27.,abs(y-356.)));
                gaze.y+=brow*pout*clamp(5.-.32*x,-6.,12.);
                c=texture(atlas,uv-gaze/1254.);
                float blink=1.-(1.-face.x)*(1.-max(0.,side*expression.z));
                float blush=face.y;
                // Close from both rims. Composite premultiplied colour only
                // where the eye is occluded, then draw a continuous lash.
                vec4 layer=texture(lids,(p-vec2(160.,340.))/vec2(350.,190.));
                float crease=452.-.006*x*x;
                float lash=mix(roof+7.,crease,blink);
                float lower=mix(edge+5.,crease,blink);
                // Tuck the outer corners in as the eyelids meet.
                float corner=pow(abs((x-4.)/46.),3.)*sin(blink*3.141593);
                lower-=corner*18.;
                float opening=smoothstep(lash-1.,lash+2.,y)*(1.-smoothstep(lower-2.,lower+1.,y))
                    *smoothstep(-35.,-19.,x)*(1.-smoothstep(28.,51.,x));
                float transition=smoothstep(.0,.18,blink);
                float cover=transition*(1.-opening*(1.-smoothstep(.86,1.,blink)));
                c.rgb=c.rgb*(1.-cover*layer.a)+layer.rgb*cover*c.a;
                float taper=smoothstep(-36.,-8.,x)*(1.-smoothstep(31.,61.,x));
                float width=mix(6.5,4.1,blink)*taper;
                float ink=(1.-smoothstep(width-1.,width+1.,abs(y-lash)))*taper;
                float flick=abs(y-lash+(x-32.)*.45);
                ink=max(ink,(1.-smoothstep(.7,2.4,flick))*smoothstep(29.,36.,x)*(1.-smoothstep(37.,50.,x)));
                c.rgb=mix(c.rgb,vec3(.26,.165,.33)*c.a,ink*transition);
                vec2 cheek=vec2(x-16.,y-486.);
                vec2 local=cheek/vec2(33.,14.);
                float tint=exp(-dot(local,local));
                float marks=1.-smoothstep(.5,1.6,abs(mod(cheek.x+cheek.y*.42+4.,8.)-4.));
                marks*=(1.-smoothstep(11.,16.,abs(cheek.x)))*(1.-smoothstep(3.,6.,abs(cheek.y)));
                c.rgb=mix(c.rgb,vec3(.978,.398,.472)*c.a,blush*(.36*tint+.23*marks));
                vec2 m=p-vec2(333.,489.);
                float smile=mix(1.5-.039*m.x*m.x,-1.6+.045*m.x*m.x,pout);
                float mouth=1.-smoothstep(1.6,3.,abs(m.y-smile));
                mouth*=1.-smoothstep(6.,10.,abs(m.x));
                c.rgb=mix(c.rgb,vec3(.992,.91,.874)*c.a,max(blush,pout)*(1.-smoothstep(6.,11.,length(m))));
                c.rgb=mix(c.rgb,vec3(.405,.215,.33)*c.a,mouth*max(blush,pout));
            }
            color=c*smoothstep(.025,.16,c.a);
        }`)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program))
    gl.useProgram(program)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true)
    lidLayer(gl,program)
    const face=gl.getUniformLocation(program,"face")
    const expression=gl.getUniformLocation(program,"expression")
    const textures=await Promise.all(["atlas.png","hair.png","arms.png"].map(async file=>{
        const im=new Image()
        im.src=new URL(file,import.meta.url)
        await im.decode()
        const texture=gl.createTexture()
        gl.bindTexture(gl.TEXTURE_2D,texture)
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,im)
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE)
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
        gl.generateMipmap(gl.TEXTURE_2D)
        return {texture,mask:rigPickMask(im)}
    }))
    const N=32, stride=N+1, length=stride*stride*4
    const indices=[]
    for(let y=0;y<N;y++)for(let x=0;x<N;x++){
        const i=y*stride+x
        indices.push(i,i+1,i+stride, i+1,i+stride+1,i+stride)
    }
    const picker=rigPicker(indices,length)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer())
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(indices),gl.STATIC_DRAW)
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER,length*Float32Array.BYTES_PER_ELEMENT,gl.DYNAMIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0,4,gl.FLOAT,false,0,0)
    function draw(rect,transform,blink=-1,blush=0,look=0,lookY=0,mood=0,part="",side=0,textureIndex=rect?0:1,wink=0) {
        const {texture,mask}=textures[textureIndex]
        const layer=picker.next(mask,part,side)
        const vertices=layer.points
        let left=Infinity, top=Infinity, right=-Infinity, bottom=-Infinity
        gl.bindTexture(gl.TEXTURE_2D,texture)
        gl.uniform3f(face,blink,blush,look)
        gl.uniform3f(expression,lookY,mood,wink)
        const [x,y,w,h]=rect||[0,0,mask.width,mask.height]
        let i=0
        for(let row=0;row<=N;row++) for(let col=0;col<=N;col++){
            const u=col/N,v=row/N
            const [a,b]=transform(u,v)
            left=Math.min(left,a); right=Math.max(right,a)
            top=Math.min(top,b); bottom=Math.max(bottom,b)
            vertices[i++]=a
            vertices[i++]=b
            vertices[i++]=(x+w*u)/mask.width
            vertices[i++]=(y+h*v)/mask.height
        }
        Object.assign(layer,{left,top,right,bottom})
        gl.bufferSubData(gl.ARRAY_BUFFER,0,vertices)
        gl.drawElements(gl.TRIANGLES,indices.length,gl.UNSIGNED_SHORT,0)
    }
    function clear(){
        picker.reset()
        const scale=Math.min(2,devicePixelRatio)
        if(canvas.width!==Math.round(500*scale)){
            canvas.width=Math.round(500*scale)
            canvas.height=Math.round(410*scale)
        }
        gl.viewport(0,0,canvas.width,canvas.height)
        gl.clear(gl.COLOR_BUFFER_BIT)
    }
    return {clear,draw,hit:picker.hit}
}
