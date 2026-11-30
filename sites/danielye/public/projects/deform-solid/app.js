import {sliceTriangles, contourChains} from './mesh-section.js';
(() => {
  const $ = s => document.querySelector(s);
  const labels = {reference:'Reference / Four-hole solid',deformed:'Deformed / Nonlinear Q1 map','cut-first':'A / Pocket follows the material','cut-after':'B / Fixed spatial tool',transported:'C / Tool follows the material'};
  const colors = {reference:[.60,.66,.69],deformed:[.60,.66,.69],'cut-first':[.46,.62,.66],'cut-after':[.46,.62,.66],transported:[.46,.62,.66]};
  const comparisonHeight = 0.6264289927536667;
  const surfaceColors = {'cut-first':'#23718a','cut-after':'#c55c1c',transported:'#183a53'};
  const meshes = new Map(), pending = new Map();
  let models = {}, current = 'cut-after', requestId = 0;
  let angle = -2.40, elevation = .30, distance = .27, target = [.09,.18,.63], detail = true;
  let comparing = false, savedClip = '1.2', touchRotation = false, capBuffer, planeBuffer;
  const canvas = $('#solid');
  const gl = canvas.getContext('webgl',{antialias:true,alpha:true,stencil:true,preserveDrawingBuffer:true});
  let program,position,normal,uniforms={};
  function shader(type,source){const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;}
  function initialize(){
    if(!gl)throw Error('WebGL unavailable');
    program=gl.createProgram();
    gl.attachShader(program,shader(gl.VERTEX_SHADER,`attribute vec3 position;attribute vec3 normal;uniform vec3 target;uniform vec3 right;uniform vec3 up;uniform vec3 front;uniform float distance;uniform float aspect;varying vec3 n;varying vec3 world;void main(){vec3 p=position-target;float x=dot(p,right),y=dot(p,up),z=dot(p,front)-distance;gl_Position=vec4(2.2*x/aspect,2.2*y,-1.001*z-.02001,-z);n=normal;world=position;}`));
    gl.attachShader(program,shader(gl.FRAGMENT_SHADER,`precision highp float;uniform vec3 color;uniform float clipZ;varying vec3 n;varying vec3 world;void main(){if(world.z>clipZ)discard;vec3 v=normalize(n);float l=abs(dot(v,normalize(vec3(.4,-.65,1.))));float rim=pow(abs(v.z),1.5);vec3 c=color*(.50+.48*l)+vec3(.09)*rim;gl_FragColor=vec4(c,1.);}`));
    gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);position=gl.getAttribLocation(program,'position');normal=gl.getAttribLocation(program,'normal');
    ['target','right','up','front','distance','aspect','color','clipZ'].forEach(n=>uniforms[n]=gl.getUniformLocation(program,n));
    gl.enable(gl.DEPTH_TEST);gl.enableVertexAttribArray(position);gl.enableVertexAttribArray(normal);
    capBuffer = gl.createBuffer(); planeBuffer = gl.createBuffer();
    new ResizeObserver(draw).observe(canvas);
    canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();$('#viewer-error').hidden=false;});
    canvas.addEventListener('webglcontextrestored',()=>location.reload());
  }
  function bufferMesh(positions){
    const normals=new Float32Array(positions.length);
    for(let i=0;i<positions.length;i+=9){let ax=positions[i+3]-positions[i],ay=positions[i+4]-positions[i+1],az=positions[i+5]-positions[i+2],bx=positions[i+6]-positions[i],by=positions[i+7]-positions[i+1],bz=positions[i+8]-positions[i+2];let nx=ay*bz-az*by,ny=az*bx-ax*bz,nz=ax*by-ay*bx,l=Math.hypot(nx,ny,nz)||1;for(let k=0;k<3;k++)normals.set([nx/l,ny/l,nz/l],i+k*3);}
    const upload=array=>{const b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,array,gl.STATIC_DRAW);return b;};
    return {positions,position:upload(positions),normal:upload(normals),count:positions.length/3};
  }
  function meshSection(mesh, height) {
    if (mesh.section?.height === height) return mesh.section;
    const {fan, pocket} = sliceTriangles(mesh.positions, height);
    mesh.section = {height, fan, chains:contourChains(pocket)};
    return mesh.section;
  }

  function drawCap(mesh, height) {
    if (!gl.getContextAttributes().stencil) return;
    const {fan} = meshSection(mesh, height);
    if (!fan.length) return;
    // XOR the fan into the stencil. A planar rectangle then shades odd parity.
    const plane = new Float32Array([0,0,height, 1.2,0,height, 0,1.2,height, 0,1.2,height, 1.2,0,height, 1.2,1.2,height]);
    gl.disableVertexAttribArray(normal);
    gl.vertexAttrib3f(normal,0,0,1);
    gl.uniform1f(uniforms.clipZ,2);
    gl.enable(gl.STENCIL_TEST);
    gl.stencilFunc(gl.ALWAYS,0,1);
    gl.stencilOp(gl.KEEP,gl.KEEP,gl.INVERT);
    gl.colorMask(false,false,false,false);
    gl.depthMask(false);
    gl.disable(gl.DEPTH_TEST);
    gl.bindBuffer(gl.ARRAY_BUFFER,capBuffer);
    gl.bufferData(gl.ARRAY_BUFFER,fan,gl.DYNAMIC_DRAW);
    gl.vertexAttribPointer(position,3,gl.FLOAT,false,0,0);
    gl.drawArrays(gl.TRIANGLES,0,fan.length/3);
    gl.depthMask(true);
    gl.colorMask(true,true,true,true);
    gl.enable(gl.DEPTH_TEST);
    gl.stencilFunc(gl.NOTEQUAL,0,1);
    gl.stencilOp(gl.KEEP,gl.KEEP,gl.KEEP);
    gl.uniform3fv(uniforms.color,[.79,.85,.85]);
    gl.bindBuffer(gl.ARRAY_BUFFER,planeBuffer);
    gl.bufferData(gl.ARRAY_BUFFER,plane,gl.DYNAMIC_DRAW);
    gl.vertexAttribPointer(position,3,gl.FLOAT,false,0,0);
    gl.drawArrays(gl.TRIANGLES,0,6);
    gl.disable(gl.STENCIL_TEST);
    gl.enableVertexAttribArray(normal);
  }

  function drawComparison(right, up, front) {
    const svg = $('#comparison-lines');
    svg.replaceChildren();
    if (!comparing || !meshes.has('cut-first')) return;
    const w=canvas.clientWidth, h=canvas.clientHeight;
    svg.setAttribute('viewBox', [0,0,w,h].join(' '));
    function project(point) {
      const delta = point.map((v,i)=>v-target[i]);
      const dot = axis => delta.reduce((sum,v,i)=>sum+v*axis[i],0);
      const scale = 1.1*h/(distance-dot(front));
      return (w/2+scale*dot(right)).toFixed(2)+' '+(h/2-scale*dot(up)).toFixed(2);
    }
    for (const name of ['cut-first',current]) {
      const section = meshSection(meshes.get(name),comparisonHeight);
      const d = section.chains.map(chain=>'M'+chain.map(project).join(' L')).join(' ');
      el('path',{d,fill:'none',stroke:surfaceColors[name],'stroke-width':name==='cut-first'?5:2.8,
        'stroke-dasharray':name==='transported'?'7 5':'none','stroke-linejoin':'round'},svg);
    }
  }

  function draw() {
    if (!program) return;
    const mesh = meshes.get(current);
    const dpr = Math.min(window.devicePixelRatio||1,2), w=Math.round(canvas.clientWidth*dpr), h=Math.round(canvas.clientHeight*dpr);
    if (canvas.width!==w || canvas.height!==h) {canvas.width=w; canvas.height=h;}
    gl.viewport(0,0,w,h);
    gl.clearColor(0,0,0,0);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT|gl.STENCIL_BUFFER_BIT);
    if (!mesh) {$('#comparison-lines').replaceChildren();return;}
    const ca=Math.cos(angle),sa=Math.sin(angle),ce=Math.cos(elevation),se=Math.sin(elevation);
    const right=[-sa,ca,0], up=[-se*ca,-se*sa,ce], front=[ce*ca,ce*sa,se];
    gl.uniform3fv(uniforms.target,target);gl.uniform3fv(uniforms.right,right);gl.uniform3fv(uniforms.up,up);gl.uniform3fv(uniforms.front,front);
    const height = comparing ? comparisonHeight : Number($('#clip').value);
    gl.uniform1f(uniforms.distance,distance);gl.uniform1f(uniforms.aspect,w/h);gl.uniform3fv(uniforms.color,colors[current]);gl.uniform1f(uniforms.clipZ,height);
    for(const [key,location] of [['position',position],['normal',normal]]){gl.bindBuffer(gl.ARRAY_BUFFER,mesh[key]);gl.vertexAttribPointer(location,3,gl.FLOAT,false,0,0);}
    gl.drawArrays(gl.TRIANGLES,0,mesh.count);
    if (height < models[current].bounds[1][2]) drawCap(mesh,height);
    drawComparison(right,up,front);
  }

  async function loadMesh(name) {
    if (meshes.has(name)) return meshes.get(name);
    if (!pending.has(name)) {
      const task = fetch(models[name].file).then(async response => {
        if (!response.ok) throw Error('Mesh download failed');
        const mesh = bufferMesh(new Float32Array(await response.arrayBuffer()));
        meshes.set(name,mesh);
        return mesh;
      }).finally(()=>pending.delete(name));
      pending.set(name,task);
    }
    return pending.get(name);
  }

  function updateComparisonUI() {
    const allowed = current==='cut-after' || current==='transported';
    const button = $('#compare');
    button.disabled=!allowed;
    button.classList.toggle('selected',comparing);
    button.setAttribute('aria-pressed',String(comparing));
    $('#clip').disabled=comparing;
    const note = $('#comparison-note');
    note.textContent = comparing
      ? (current==='cut-after' ? 'B separates from A at the pocket.' : 'C follows A around the pocket.')
        + ' Both outlines are taken from the displayed meshes at z = 0.62643.'
      : 'Compare with A slices the displayed meshes at the same height and overlays their pocket outlines.';
    $('#overlay-key').hidden=!comparing;
    $('#overlay-other').textContent=current==='transported'?'C · Transported tool':'B · Fixed tool';
    $('#overlay-other').className=current==='transported'?'c':'b';
  }

  function stopComparison() {
    if (comparing) $('#clip').value=savedClip;
    comparing=false;
    updateComparisonUI();
  }
  async function selectModel(name){
    const previous=current, wasComparing=comparing;
    const token=++requestId;current=name;
    if (name==='reference' || name==='deformed') camera(false);
    else if (previous==='reference' || previous==='deformed' || (wasComparing && name==='cut-first')) camera(true);
    if (!['cut-after','transported'].includes(name)) stopComparison();
    updateComparisonUI();
    $('#viewer-error').hidden=true;
    draw();
    document.querySelectorAll('[data-model]').forEach(b=>{const active=b.dataset.model===name;b.classList.toggle('selected',active);b.setAttribute('aria-pressed',String(active));});
    $('#model-label').textContent=labels[name];$('#model-meta').textContent='Loading geometry…';
    $('#mesh-download').hidden=!['cut-first','cut-after','transported'].includes(name);$('#mesh-download').href='downloads/'+name+'.obj';
    try{
      await loadMesh(name);
      if(token!==requestId)return;
      $('#model-meta').textContent=models[name].triangles.toLocaleString()+' triangles · generated 3D mesh';draw();
    }catch(e){if(token!==requestId)return;$('#model-meta').textContent='Could not load this mesh';$('#viewer-error').hidden=false;console.error(e);}
  }
  function camera(local){stopComparison();detail=local;target=local?[.09,.18,.63]:[.5,.5,.5];distance=local ? .27 : 2.35;angle=-2.40;elevation=local ? .30 : .58;$('#whole').classList.toggle('selected',!local);$('#detail').classList.toggle('selected',local);draw();}
  $('#compare').addEventListener('click',async()=>{
    if(comparing){camera(true);return;}
    const name=current;
    try {await Promise.all([loadMesh('cut-first'),loadMesh(name)]);}
    catch {$('#comparison-note').textContent='Could not load the comparison meshes. Select Compare with A to retry.';return;}
    if(name!==current || comparing)return;
    camera(true);
    savedClip=$('#clip').value;
    comparing=true;
    $('#clip').value=String(comparisonHeight);
    target=[.123,.184,comparisonHeight];angle=-Math.PI/2;elevation=1.22;distance=.185;
    updateComparisonUI();draw();
  });

  $('#touch-control').addEventListener('click',()=>{
    touchRotation=!touchRotation;
    canvas.classList.toggle('touch-rotate',touchRotation);
    $('#touch-control').setAttribute('aria-pressed',String(touchRotation));
    $('#touch-control').textContent=touchRotation?'Finish rotating':'Enable touch rotation';
  });
  let drag=null;
  canvas.addEventListener('pointerdown',e=>{if(e.pointerType==='touch' && !touchRotation)return;drag=[e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId);});
  canvas.addEventListener('pointermove',e=>{if(!drag)return;angle-=(e.clientX-drag[0])*.008;elevation=Math.max(comparing ? .55 : -1.4,Math.min(1.4,elevation+(e.clientY-drag[1])*.008));drag=[e.clientX,e.clientY];draw();});
  canvas.addEventListener('pointerup',()=>drag=null);canvas.addEventListener('pointercancel',()=>drag=null);
  canvas.addEventListener('wheel',e=>{if(document.activeElement!==canvas)return;e.preventDefault();distance=Math.max(.055,Math.min(8,distance*Math.exp(e.deltaY*.001)));draw();},{passive:false});
  canvas.addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','+','-','='].includes(e.key))return;e.preventDefault();if(e.key==='ArrowLeft')angle-=.1;if(e.key==='ArrowRight')angle+=.1;if(e.key==='ArrowUp')elevation=Math.min(1.4,elevation+.1);if(e.key==='ArrowDown')elevation=Math.max(comparing ? .55 : -1.4,elevation-.1);if(['+','='].includes(e.key))distance=Math.max(.055,distance*.9);if(e.key==='-')distance=Math.min(8,distance/ .9);draw();});
  document.querySelectorAll('[data-model]').forEach(b=>b.addEventListener('click',()=>selectModel(b.dataset.model)));
  $('#whole').addEventListener('click',()=>camera(false));$('#detail').addEventListener('click',()=>camera(true));$('#reset').addEventListener('click',()=>{camera(detail);$('#clip').value=1.2;draw();});$('#clip').addEventListener('input',draw);
  fetch('models/index.json').then(r=>{if(!r.ok)throw Error('Mesh index failed');return r.json();}).then(data=>{models=data;initialize();return selectModel(current);}).catch(e=>{$('#viewer-error').hidden=false;$('#model-meta').textContent='3D preview unavailable';console.error(e);});

  let sections,localSection=true;
  const NS='http://www.w3.org/2000/svg';
  function el(name,attributes,parent){const node=document.createElementNS(NS,name);for(const[k,v]of Object.entries(attributes))node.setAttribute(k,v);parent.appendChild(node);return node;}
  function sectionDraw(){
    if(!sections)return;const svg=$('#section-svg'),i=+$('#plane').value;svg.replaceChildren();
    const box=localSection?[.064,.19,.116,.25]:[-.025,1.17,-.025,1.12];let [x0,x1,y0,y1]=box;
    const width = svg.clientWidth < 580 ? 520 : 1000;
    svg.setAttribute('viewBox','0 0 '+width+' 540');
    const scale=Math.min((width-110)/(x1-x0),440/(y1-y0)),ox=(width-scale*(x1-x0))/2,oy=(540-scale*(y1-y0))/2;
    const x=v=>ox+(v-x0)*scale,y=v=>540-oy-(v-y0)*scale;
    const defs=el('defs',{},svg),clip=el('clipPath',{id:'plot-clip'},defs);el('rect',{x:ox,y:oy,width:scale*(x1-x0),height:scale*(y1-y0)},clip);
    el('rect',{x:ox,y:oy,width:scale*(x1-x0),height:scale*(y1-y0),fill:'white',stroke:'#e5e5ed'},svg);
    const step=localSection?.05:.25;
    for(let v=Math.ceil(x0/step)*step;v<=x1;v+=step){el('line',{x1:x(v),x2:x(v),y1:oy,y2:540-oy,stroke:'#eeeef3'},svg);el('text',{x:x(v),y:540-oy+23,'text-anchor':'middle'},svg).textContent=v.toFixed(2);}
    for(let v=Math.ceil(y0/step)*step;v<=y1;v+=step){el('line',{x1:ox,x2:width-ox,y1:y(v),y2:y(v),stroke:'#eeeef3'},svg);el('text',{x:ox-12,y:y(v)+4,'text-anchor':'end'},svg).textContent=v.toFixed(2);}
    const group=el('g',{'clip-path':'url(#plot-clip)'},svg),styles=[['cut_then_deform','#23718a',''],['deform_then_cut','#c55c1c',''],['transported_tool_cut','#183a53','7 5']];
    for(const [role,color,dash]of styles)for(const loop of sections[role][i].loops){const d=loop.uv.map((p,j)=>(j?'L':'M')+x(p[0]).toFixed(3)+','+y(p[1]).toFixed(3)).join(' ')+'Z';el('path',{d,fill:'none',stroke:color,'stroke-width':role==='cut_then_deform'?4:2,'stroke-dasharray':dash,'vector-effect':'non-scaling-stroke'},group);}
    $('#section-count').textContent=i===2?'Above the pocket · profiles coincide':'Through the pocket · A ≈ C';
    for (const [id,active] of [['section-whole',!localSection],['section-detail',localSection]]) {
      $('#'+id).setAttribute('aria-pressed',String(active));
    }
  }
  window.matchMedia('(max-width: 620px)').addEventListener('change',sectionDraw);
  $('#plane').addEventListener('change',sectionDraw);
  $('#section-whole').addEventListener('click',()=>{localSection=false;$('#section-whole').classList.add('selected');$('#section-detail').classList.remove('selected');sectionDraw();});
  $('#section-detail').addEventListener('click',()=>{localSection=true;$('#section-detail').classList.add('selected');$('#section-whole').classList.remove('selected');sectionDraw();});
  fetch('data/sections.json').then(r=>{if(!r.ok)throw Error('Sections failed');return r.json();}).then(data=>{sections=data;sectionDraw();}).catch(e=>{$('#section-count').textContent='See the section figure for contours';console.error(e);});
})();
