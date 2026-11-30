// Read-only projection of saved native scene geometry; no editing state is mirrored.
export class ScenePreview {
  constructor(container) {
    this.container=container; this.canvas=container.querySelector('canvas'); this.context=this.canvas.getContext('2d');this.yaw=.65;this.pitch=.35;this.zoom=1;this.faces=[];
    this.observer=new ResizeObserver(()=>this.draw());this.observer.observe(container);
    let pointer;
    this.canvas.addEventListener('pointerdown',e=>{pointer=[e.clientX,e.clientY];this.canvas.setPointerCapture(e.pointerId);});
    this.canvas.addEventListener('pointermove',e=>{if(!pointer)return;this.yaw+=(e.clientX-pointer[0])*.008;this.pitch=Math.max(-1.4,Math.min(1.4,this.pitch+(e.clientY-pointer[1])*.008));pointer=[e.clientX,e.clientY];this.draw();});
    this.canvas.addEventListener('pointerup',()=>pointer=null);this.canvas.addEventListener('pointercancel',()=>pointer=null);
    this.canvas.addEventListener('wheel',e=>{if(!this.faces.length)return;e.preventDefault();this.zoom=Math.max(.2,Math.min(5,this.zoom*Math.exp(-e.deltaY*.001)));this.draw();},{passive:false});
  }
  load(scene) {
    const faces=[];let total=0;let min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
    const rotate=(p,axis,a)=>{const c=Math.cos(a),s=Math.sin(a),[x,y,z]=p;return axis===0?[x,y*c-z*s,y*s+z*c]:axis===1?[x*c+z*s,y,-x*s+z*c]:[x*c-y*s,x*s+y*c,z];};
    for(const object of scene.objects||[]) {
      if(!object.visible)continue;const t=object.transform||{},pos=object.mesh?.positions||[],polygons=object.mesh?.faces||[];
      total+=pos.length;for(const field of ['translation','rotation_degrees','scale']){if(t[field]!==undefined&&(!Array.isArray(t[field])||t[field].length!==3||!t[field].every(v=>Number.isFinite(v)&&Math.abs(v)<=1e6)))throw Error('Ungültige Transformation.');}
      if(total>100000||faces.length+polygons.length>20000)throw Error('Szene ist für die schnelle Vorschau zu gross. Im nativen Editor öffnen.');
      const transformed=pos.map(v=>{if(!Array.isArray(v)||v.length!==3||!v.every(Number.isFinite))throw Error('Ungültige Geometrie.');let p=v.map((x,i)=>x*(t.scale?.[i]??1));for(const axis of [2,1,0])p=rotate(p,axis,(t.rotation_degrees?.[axis]||0)*Math.PI/180);p=p.map((x,i)=>x+(t.translation?.[i]||0));p.forEach((x,i)=>{min[i]=Math.min(min[i],x);max[i]=Math.max(max[i],x);});return p;});
      const color=object.color||[.6,.8,.7];for(const indices of polygons){if(indices.length<3||indices.some(i=>!Number.isInteger(i)||!transformed[i]))continue;faces.push({points:indices.map(i=>transformed[i]),color});}
    }
    this.faces=faces;this.center=min.map((v,i)=>Number.isFinite(v)?(v+max[i])/2:0);this.extent=Math.max(1,...max.map((v,i)=>v-min[i]).filter(Number.isFinite));this.zoom=1;
    const empty=this.container.querySelector('.scene-empty');if(empty)empty.hidden=faces.length>0;this.draw();
  }
  draw() {
    const bounds=this.container.getBoundingClientRect();if(!bounds.width||!bounds.height)return;const ratio=Math.min(2,devicePixelRatio||1),w=bounds.width,h=bounds.height;this.canvas.width=w*ratio;this.canvas.height=h*ratio;
    const c=this.context;c.scale(ratio,ratio);c.fillStyle='#151c1e';c.fillRect(0,0,w,h);
    c.strokeStyle='#263234';c.lineWidth=.7;for(let x=-w;x<w*2;x+=38){c.beginPath();c.moveTo(w/2+(x-w/2)*.15,h*.38);c.lineTo(x,h);c.stroke();}for(let i=0;i<9;i++){const y=h*.38+Math.pow(i/8,1.8)*h*.62;c.beginPath();c.moveTo(0,y);c.lineTo(w,y);c.stroke();}
    if(!this.faces.length)return;const scale=Math.min(w,h)*.8/this.extent*this.zoom,sy=Math.sin(this.yaw),cy=Math.cos(this.yaw),sp=Math.sin(this.pitch),cp=Math.cos(this.pitch);
    const project=p=>{const [x,y,z]=p.map((v,i)=>v-this.center[i]);const xx=x*cy+z*sy,zz=-x*sy+z*cy;return [w/2+xx*scale,h/2-(y*cp-zz*sp)*scale,y*sp+zz*cp];};
    const polygons=this.faces.map(f=>({...f,screen:f.points.map(project)})).sort((a,b)=>a.screen.reduce((s,p)=>s+p[2],0)/a.screen.length-b.screen.reduce((s,p)=>s+p[2],0)/b.screen.length);
    for(const f of polygons){const [a,b,d]=f.screen;const light=.65+Math.min(.3,Math.abs((b[0]-a[0])*(d[1]-a[1])-(b[1]-a[1])*(d[0]-a[0]))/(scale*scale+1)*.25);c.beginPath();f.screen.forEach((p,i)=>i?c.lineTo(p[0],p[1]):c.moveTo(p[0],p[1]));c.closePath();c.fillStyle=`rgb(${f.color.map(v=>Math.round(Math.max(0,Math.min(1,v))*255*light)).join(',')})`;c.fill();c.strokeStyle='#c7e7d950';c.lineWidth=.7;c.stroke();}
  }
  destroy(){this.observer.disconnect();}
}
