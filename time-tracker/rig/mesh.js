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
        uniform vec2 face;
        in vec2 uv;
        out vec4 color;
        void main(){
            vec4 c=texture(atlas,uv);
            // Lid curves are local to each eye, below the bangs.
            if(face.x>=0.){
                vec2 p=uv*1254.;
                float side=p.x<333.?-1.:1.;
                vec2 d=p-vec2(333.+side*73.,442.);
                float u=d.x*side/54.;
                float lid=451.-12.*u*u-3.*u;
                float roof=398.+16.*u*u;
                float mask=smoothstep(roof-9.,roof+5.,p.y)*(1.-smoothstep(473.,487.,p.y));
                mask*=smoothstep(-.94,-.71,u)*(1.-smoothstep(1.06,1.34,u));
                mask=max(mask,smoothstep(405.,418.,p.y)*(1.-smoothstep(433.,442.,p.y))
                    *smoothstep(.65,.92,u)*(1.-smoothstep(1.32,1.5,u)));
                vec3 skin=mix(vec3(.955,.823,.781),vec3(.998,.912,.877),smoothstep(393.,470.,p.y));
                float line=(1.-smoothstep(3.,5.6,abs(p.y-lid)))*(1.-smoothstep(.68,1.,abs(u)));
                vec3 closed=mix(skin,vec3(.22,.14,.31),line);
                c.rgb=mix(c.rgb,closed*c.a,mask*face.x);
                vec2 mouth=p-vec2(333.,490.);
                c.rgb=mix(c.rgb,vec3(.992,.91,.874)*c.a,face.y*(1.-smoothstep(6.,12.,length(mouth))));
                float smile=(1.-smoothstep(1.6,3.4,abs(mouth.y+mouth.x*mouth.x*.026)))
                    *(1.-smoothstep(9.,14.,abs(mouth.x)));
                c.rgb=mix(c.rgb,vec3(.41,.19,.29)*c.a,smile*face.y);
                vec2 blush=(p-vec2(333.+side*107.,485.))/vec2(44.,17.);
                c.rgb=mix(c.rgb,vec3(.98,.46,.55)*c.a,.48*face.y*exp(-dot(blush,blush)));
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
    function draw(rect,transform,blink=-1,blush=0) {
        gl.bindTexture(gl.TEXTURE_2D,textures[rect?0:1])
        gl.uniform2f(face,blink,blush)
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
