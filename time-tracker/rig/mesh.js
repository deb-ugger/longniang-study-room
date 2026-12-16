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
        uniform vec3 face;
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
                c=texture(atlas,uv-vec2(8.,4.)*face.z*iris/1254.);
                float blink=face.x;
                float blush=face.y;
                float crease=455.-.0062*x*x;
                float lash=mix(roof+7.,crease,blink);
                float mask=smoothstep(-41.,-31.,x)*(1.-smoothstep(49.,57.,x));
                mask*=smoothstep(roof-9.,roof+1.,y)*(1.-smoothstep(edge-1.,edge+4.,y));
                // Outer lashes cross the hair. Reveal the lavender lock behind them.
                float corner=smoothstep(44.,56.,x)*(1.-smoothstep(73.,79.,x));
                corner*=smoothstep(410.,428.,y)*(1.-smoothstep(431.,445.,y));
                c.rgb=mix(c.rgb,vec3(.87,.837,.939)*c.a,corner*smoothstep(0.,.4,blink));
                float cover=1.-smoothstep(lash-2.,lash+2.,y);
                float bottom=mix(edge+4.,crease,blink);
                float lower=smoothstep(bottom-2.,bottom+2.,y);
                vec3 skin=mix(vec3(.963,.834,.796),vec3(.993,.902,.865),smoothstep(398.,474.,y));
                float transition=smoothstep(.0,.24,blink);
                c.rgb=mix(c.rgb,skin*c.a,mask*transition*max(cover,lower));
                float taper=smoothstep(-35.,-7.,x)*(1.-smoothstep(31.,62.,x));
                float width=mix(6.,3.4,blink)*taper;
                float ink=(1.-smoothstep(width-.85,width+1.,abs(y-lash)))*taper;
                float flick=abs(y-lash+(x-34.)*.42);
                ink=max(ink,(1.-smoothstep(1.,3.,flick))*smoothstep(31.,37.,x)*(1.-smoothstep(39.,50.,x)));
                c.rgb=mix(c.rgb,vec3(.26,.165,.33)*c.a,ink*transition);
                vec2 cheek=vec2(x-16.,y-486.);
                vec2 local=cheek/vec2(33.,14.);
                float tint=exp(-dot(local,local));
                float marks=1.-smoothstep(.5,1.6,abs(mod(cheek.x+cheek.y*.42+4.,8.)-4.));
                marks*=(1.-smoothstep(11.,16.,abs(cheek.x)))*(1.-smoothstep(3.,6.,abs(cheek.y)));
                c.rgb=mix(c.rgb,vec3(.978,.398,.472)*c.a,blush*(.36*tint+.23*marks));
                vec2 m=p-vec2(333.,489.);
                float mouth=1.-smoothstep(1.6,3.,abs(m.y-1.5+.039*m.x*m.x));
                mouth*=1.-smoothstep(6.,10.,abs(m.x));
                c.rgb=mix(c.rgb,vec3(.992,.91,.874)*c.a,blush*(1.-smoothstep(6.,11.,length(m))));
                c.rgb=mix(c.rgb,vec3(.405,.215,.33)*c.a,mouth*blush);
            }
            color=c*smoothstep(.025,.16,c.a);
        }`)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program))
    gl.useProgram(program)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true)
    const face=gl.getUniformLocation(program,"face")
    const textures=await Promise.all(["atlas.png","hair.png"].map(async file=>{
        const im=new Image()
        im.src=new URL(file,import.meta.url)
        await im.decode()
        const texture=gl.createTexture()
        gl.bindTexture(gl.TEXTURE_2D,texture)
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,im)
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE)
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
        gl.generateMipmap(gl.TEXTURE_2D)
        return texture
    }))
    const N=32, stride=N+1, vertices=new Float32Array(stride*stride*4)
    const indices=[]
    for(let y=0;y<N;y++)for(let x=0;x<N;x++){
        const i=y*stride+x
        indices.push(i,i+1,i+stride, i+1,i+stride+1,i+stride)
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer())
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(indices),gl.STATIC_DRAW)
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER,vertices.byteLength,gl.DYNAMIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0,4,gl.FLOAT,false,0,0)
    function draw(rect,transform,blink=-1,blush=0,look=0) {
        gl.bindTexture(gl.TEXTURE_2D,textures[rect?0:1])
        gl.uniform3f(face,blink,blush,look)
        const [x,y,w,h]=rect||[0,0,1254,1254]
        let i=0
        for(let row=0;row<=N;row++) for(let col=0;col<=N;col++){
            const u=col/N,v=row/N
            const [a,b]=transform(u,v)
            vertices[i++]=a
            vertices[i++]=b
            vertices[i++]=(x+w*u)/1254
            vertices[i++]=(y+h*v)/1254
        }
        gl.bufferSubData(gl.ARRAY_BUFFER,0,vertices)
        gl.drawElements(gl.TRIANGLES,indices.length,gl.UNSIGNED_SHORT,0)
    }
    function clear(){
        const scale=Math.min(2,devicePixelRatio)
        if(canvas.width!==Math.round(500*scale)){
            canvas.width=Math.round(500*scale)
            canvas.height=Math.round(410*scale)
        }
        gl.viewport(0,0,canvas.width,canvas.height)
        gl.clear(gl.COLOR_BUFFER_BIT)
    }
    return {clear,draw}
}
