import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {DOLLS} from '../src/config/balance.ts'

const {sin,cos,PI,abs,hypot}=Math, V=T.Vector3
const pow=(x,n)=>Math.sign(x)*abs(x)**n
const ink='#351f27', pink='#f79092'
export function doll(id,large=false){
 const spec=DOLLS.find(d=>d.id===id)
 const {main:M,belly:B,accent:A}=spec.colors
 const cloth=[], beads=[], canvas=document.createElement('canvas')
 canvas.width=canvas.height=1024
 const ctx=canvas.getContext('2d')
 let seed=17
 const random=()=> (seed=seed*16807%2147483647)/2147483647
 // 두 큰 원단 조각과 작은 부속을 한 장에 배치한다. 좌표는 cm.
 let big=0,mid=0,small=0
 function piece(center,r,paint=M,n=12,h=9,warp=null,exp=.88,slot=1){
  if(large){
   n=4*Math.round(n*1.45/4)
   h=Math.round(h*1.45)
  }
  const size=[512,256,128][slot]
  const k=slot===0?big++:slot===1?mid++:small++
  const ox=k%(1024/size)*size,oy=(slot===0?0:slot===1?512:768)+Math.floor(k*size/1024)*size
  if(oy+size>1024||mid>4||big>2)throw Error(id+' atlas')
  const point=(u,v)=>{
   const a=(u-.5)*2*PI,b=v*PI,t=pow(cos(b),exp),s=pow(sin(b),exp)
   let p=[s*pow(sin(a),exp)*r[0],t*r[1],s*pow(cos(a),exp)*r[2]]
   if(large){
    // 관절 뿌리와 앉은 면에 얕은 주름을 모은다.
    const fold=Math.exp(-((t+.63)**2)/.024)
    const pinch=1-fold*(.036+.027*cos(5*a))-.012*sin(3*a)*s
    p[0]*=pinch
    p[2]*=pinch
    if(slot===0&&t<-.8)p[1]+=r[1]*(t+.8)**2*1.3
   }
   if(warp)p=warp(...p,t)
   return [p[0]+center[0],p[1]+center[1],p[2]+center[2]]
  }
  const pos=[],uv=[],ix=[]
  for(let j=0;j<=h;j++)for(let i=0;i<=n;i++){
   const u=i/n,v=j/h
   pos.push(...point(u,v));uv.push((ox+4+u*(size-8))/1024,1-(oy+4+v*(size-8))/1024)
   const a=j*(n+1)+i,b=a+n+1
   if(i<n&&j<h){if(j)ix.push(a,b,a+1);if(j<h-1)ix.push(a+1,b,b+1)}
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  g.setIndex(ix);g.computeVertexNormals()
  const normal=g.attributes.normal
  for(let j=0;j<=h;j++){
   const indices=(!j||j===h?Array.from({length:n+1},(_,i)=>i):[0,n]).map(i=>i+j*(n+1))
   const avg=new V()
   for(const i of indices)avg.add(new V().fromBufferAttribute(normal,i))
   avg.normalize()
   for(const i of indices)normal.setXYZ(i,...avg)
  }
  cloth.push(g)
  const im=ctx.createImageData(size,size),rgb=new Map()
  for(let j=0;j<size;j++)for(let i=0;i<size;i++){
   const u=(i-3.5)/(size-8),v=Math.min(1,Math.max(0,(j-3.5)/(size-8)))
   const [x,y,z]=point(u,v)
   let color=typeof paint==='function'?paint(x,y,z,u,v):paint
   if(!rgb.has(color))rgb.set(color,color.slice(1).match(/../g).map(c=>parseInt(c,16)))
   const seam=abs(abs(u-.5)-.25)*size
   const thread=large?seam<1.8&&j%12<8:seam<1.25&&j%9<6
   const fuzz=(random()+random()-1)*19+3*sin(i*2+j*.6)
   const idx=4*(j*size+i)
   const relief=large?1-.18*Math.exp(-seam*seam/12)+.075*Math.exp(-((seam-4)**2)/4):1
   for(let c=0;c<3;c++)im.data[idx+c]=rgb.get(color)[c]*(thread?.64:seam<2.1?.92:1)*relief+fuzz
   im.data[idx+3]=255
  }
  ctx.putImageData(im,ox,oy)
  if(large){
   ctx.save()
   ctx.beginPath();ctx.rect(ox,oy,size,size);ctx.clip()
   for(const tint of ['#49213516','#fff8dd26']){
    ctx.strokeStyle=tint;ctx.lineWidth=.85
    for(let batch=0;batch<size;batch++){
     ctx.beginPath()
     for(let j=0;j<size/7;j++){
      const x=random()*size,y=random()*size
      const dx=1.7*sin(x/22+y/31)+random()*2-1
      ctx.moveTo(ox+x,oy+y)
      ctx.quadraticCurveTo(ox+x+dx,oy+y+2,ox+x+dx*.7,oy+y+3+random()*4)
     }
     ctx.stroke()
    }
   }
   ctx.restore()
  }
 }
 const both=fn=>[-1,1].forEach(fn)
 const oval=(x,y,w,h)=>hypot(x/w,y/h)<1
 const patch=(x,y,w,h,color)=>{
  const t=hypot(x/w,y/h)
  if(large&&abs(t-.91)<.032){
   const phase=Math.atan2(y/h,x/w)*36
   return sin(phase)>.05?(cos(phase)>0?'#b97860':'#d79979'):'#fff4d6'
  }
  if(abs(t-.93)<.022&&sin(Math.atan2(y/h,x/w)*26)>-.3)return '#c48a73'
  return t<1?color:null
 }
 // 얼굴 자수와 볼터치
 const faces={
  bear:[2.35,9.05,8.25],bunny:[2.12,8.1,7.52],penguin:[2.32,4,3.4],
  elephant:[2.5,8.6,7.9],whale:[3.42,.1,-.52],frog:[3.25,7.1,2.15],
  octopus:[2.45,2.2,1.5],star:[2.05,.52,-.1],dino:[2.52,9.35,8.4],loafcat:[2.1,4.22,3.7]
 }
 const [ex,ey,my]=faces[id]
 function face(x,y,z){
  x=abs(x)
  if(id==='frog'&&oval(x-4,y-2.1,1,.52))return A
  if(id==='loafcat'){
   if(abs(x-ex)<.71&&abs(y-ey+.22-.53*(x-ex)**2)<.135)return ink
   if(x>3.1&&x<4.16&&abs(abs(y-3.56)-.26-.14*(x-3.1))<.078)return A
   if(y>6.05+abs(x-1.02)*2.7&&x<1.65)return A
  }
  if(id!=='frog'&&oval(x-ex-.55,y-ey+.83,.74,.4))return ['star','octopus'].includes(id)?(id==='star'?A:B):pink
  if(['bear','loafcat','bunny'].includes(id)){
   if(x<.85&&abs(y-my+.33*sin(x*PI/.85))<.115||x<.09&&y>my&&y<my+.38)return ink
   if(id!=='bunny')return patch(x,y-my,1.93,1.24,B)
  }
  if(id==='octopus'){
   const t=hypot(x,y-my)
   if(t<.47)return A
   if(t<.83)return B
  }
  if(['star','frog','whale'].includes(id)){
   const w=id==='frog'?2.75:1.02
   if(x<w&&abs(y-my+.5-.54*(x/w)**2)<.14)return ink
  }
 }
 const pear=(x,y,z,t)=>[x*(1-.105*t),y,z*(1-.07*t)]
 if(['bear','bunny','elephant','dino'].includes(id)){
  const [cy,cz,w,h,d]=({bear:[0,0,4.85,6.5,4.95],bunny:[-.3,0,4.35,5.95,4.4],elephant:[-.2,-.4,5.04,6.5,5.1],dino:[-.2,-.2,4.94,7,5]})[id]
  piece([0,cy,cz],[w,h,d],(x,y,z)=>z>0&&patch(x,y+.65,w*.72,h*.74,B)||M,20,14,pear,.88,0)
 }
 if(['bear','bunny','loafcat','elephant','dino'].includes(id)){
  const [y,z,w,h,d]=({bear:[9.4,.4,6,5,5],bunny:[8.4,.4,5.38,4.52,4.5],loafcat:[4.4,8,5.43,4.31,4.32],elephant:[8.8,.8,5.6,4.85,4.8],dino:[8.9,1.5,4.1,4.1,6.08]})[id]
  piece([0,y,z],[w,h,d],(x,Y,Z)=>{
   if(Z>z){
    if(id==='dino'&&Z>6&&oval(abs(x)-.9,Y-8.9,.2,.28))return '#285346'
    return face(x,Y,Z)||(id==='dino'&&Y<7.3?B:M)
   }
   return M
  },24,16,(x,y,z,t)=>[x*(1-.07*t),y-(id==='dino'?.09*z:0),z],.9,0)
  both(s=>{
   if(id==='bear')piece([4.2*s,13.4,0],[2.08,2.08,1.85],(x,y,z)=>z>0&&patch(x-s*4.2,y-13.4,1.34,1.38,B)||M)
   if(id==='elephant')piece([6.4*s,8.7,-.7],[3.48,3.65,2.57],(x,y,z)=>z>-.7&&patch(x-s*6.65,y-8.7,2.35,2.66,A)||M,16,12,(x,y,z,t)=>[x-.57*s*t,y,z])
   if(id==='loafcat')piece([s*3,8.16,7.8],[1.56,1.79,1.47],(x,y,z)=>z>7.8&&abs(x-3*s)<.72*(9.5-y)&&y>7.75?pink:M,12,9,(x,y,z,t)=>[x*(1-.61*t)+s*.36*t,y,z*(1-.44*t)])
  })
  if(id==='bunny')piece([0,-2.8,-3.35],[1.55,1.52,1.32],B,10,7,null,.9,2)
 }
 if(id==='penguin')piece([0,-.06,.22],[5.8,10.1,5.9],(x,y,z)=>z>.2&&(face(x,y,z)||(oval(abs(x)-1.75,y-3.4,2.74,3.74)||oval(x,y+2.6,4.4,5.45)?B:M))||M,28,23,pear,.83,0)
 if(id==='frog'){
  piece([0,.7,.2],[7.27,6.21,5.14],(x,y,z)=>z>0&&face(x,y,z)|| (y<.48-.048*x*x?B:M),28,18,pear,.85,0)
  both(s=>piece([3.2*s,7,1],[2.29,2.38,2.26],(x,y,z)=>z>1&&oval(x-3.2*s,y-7,1.43,1.57,B)?B:M,16,12))
 }
 if(id==='octopus')piece([0,2,0],[6.05,7.55,6.05],(x,y,z)=>z>0&&face(x,y,z)||(y<-2.9?B:M),28,20,(x,y,z,t)=>[x*(1+.06*t),y,z*(1+.06*t)],.84,0)
 if(id==='star')piece([0,.4,0],[5.17,4.82,3.95],(x,y,z)=>z>0&&face(x,y,z)||M,24,16,null,.86,0)
 if(id==='loafcat')piece([0,-.2,-1.22],[5.53,5,8.84],(x,y,z)=>y<-2.12?B:y>0&&[-5.7,-2,.99].some(a=>abs(z-a)<.85-.035*x*x)?A:M,24,18,(x,y,z)=>[x*(1-.019*z),y,z],.72,0)
 if(id==='whale'){
  piece([0,0,-.49],[6.04,6.15,10.22],(x,y,z)=>z>3&&face(x,y,z)|| (y>5&&oval(x,z-1,.65,.39)?A:y<-1.9+.032*x*x?B:M),32,22,(x,y,z)=>[x*(1+.028*z),y*(1+.023*z),z],.85,0)
  both(s=>piece([2.18*s,4.2,-15.8],[2.93,1.37,1.78],M,14,9,(x,y,z)=>[x,y+.28*s*x,z-.23*s*x]))
 }
 // 각 물리 관절은 별도로 닫힌 곡면으로 만들고 뿌리만 겹친다.
 for(const p of spec.parts){
  if(['torso','head'].includes(p.id))continue
  const c=p.shapes[0],a=new V(...c.a).multiplyScalar(100),b=new V(...c.b).multiplyScalar(100)
  const leg=p.id.startsWith('leg'),ear=p.id.startsWith('ear'),tail=p.id==='tail'
  if(id==='dino'&&tail)b.set(0,-4,-13.8)
  if(id==='octopus')a.multiplyScalar(.69)
  if(id==='loafcat'&&tail)a.set(0,1.9,-9.72)
  if(id==='star')a.multiplyScalar(.68)
  if(ear)a.y-=.76
  if(p.id==='trunk')a.z-=.6
  const R=c.r*108,L=a.distanceTo(b)/2+R,center=a.clone().lerp(b,.5)
  const q=new T.Quaternion().setFromUnitVectors(new V(0,1,0),b.clone().sub(a).normalize())
  const paint=(x,y,z,u,v)=>{
   if(ear&&z>-.1)return patch(abs(x)-2.36-.21*(y-13.8),y-17.23,1.04,4.05,A)||M
   if(id==='penguin'&&p.id.startsWith('foot'))return A
   if(id==='octopus'&&y<-5.5&&v>.28)return B
   if(id==='loafcat'&&y>6.9)return B
   if(leg&&z>center.z+1&&!['star','octopus','frog'].includes(id)){
    const X=abs(x)-abs(b.x),Y=y-b.y
    if(oval(X,Y+.32,R*.55,R*.44)||[-.85,0,.85].some(k=>oval(X-k,Y-.82+.3*abs(k),.32,.36)))return id==='bunny'?A:B
   }
   return M
  }
  piece(center.toArray(),[R,L,R],paint,ear||tail?16:12,ear||tail?12:10,(x,y,z,t)=>{
   const taper=id==='star'?1-.29*t:id==='dino'&&tail?.84-.32*t:1+.055*t
   const v=new V(x*taper,y,z*taper).applyQuaternion(q)
   if(ear)v.z+=.91*t**4
   if(id==='octopus')v.y+=.55*t*t
   if(id==='dino'&&tail)v.y-=.65*(1-t*t)
   return v.toArray()
  },.75,ear||leg&&id!=='octopus'||tail?1:2)
 }
 if(id==='dino')for(const [y,z,r] of [[12.35,-.7,1],[10.9,-3.44,1],[7.85,-3.99,.94],[4,-4.15,1],[.61,-5.01,1],[-2.12,-8,.94],[-2.99,-11,.75]]){
  piece([0,y,z],[.68,r*1.36,r*1.24],A,8,6,null,.92,2)
 }
 const body=mergeGeometries(cloth)
 const mesh=new T.Mesh(body)
 function bead(x,y,w,h,d,color){
  const hit=new T.Raycaster(new V(x,y,22),new V(0,0,-1)).intersectObject(mesh)[0]
  if(!hit)throw Error(id+' face')
  const q=new T.Quaternion().setFromUnitVectors(new V(0,0,1),hit.normal.normalize())
  function add(pos,w,h,d,color,n){
   const g=new T.SphereGeometry(1,n,n/2).scale(w,h,d).applyQuaternion(q).translate(...pos)
   const col=new T.Color(color)
   g.setAttribute('color',new T.Float32BufferAttribute(Array.from({length:g.attributes.position.count},()=>col.toArray()).flat(),3))
   beads.push(g)
  }
  add(hit.point,w,h,d,color,12)
  if(color==='#1c141b')add(new V(-w*.3,h*.36,d*.86).applyQuaternion(q).add(hit.point),w*.28,w*.28,.07,'#ffffff',8)
 }
 if(id!=='loafcat')both(s=>bead(s*ex,ey,.445,.52,.265,'#1c141b'))
 if(['bear','bunny','loafcat'].includes(id))bead(0,my+.44,id==='bear'?.65:.42,.34,.23,id==='bear'?A:id==='bunny'?pink:ink)
 if(id==='penguin')bead(0,3.29,1.04,.6,.73,A)
 const tex=new T.CanvasTexture(canvas);tex.colorSpace=T.SRGBColorSpace
 mesh.material=new T.MeshStandardMaterial({map:tex,roughness:.96})
 const group=new T.Group()
 group.add(mesh,new T.Mesh(mergeGeometries(beads),new T.MeshStandardMaterial({vertexColors:true,roughness:.15})))
 const bounds=new T.Box3()
 for(const p of spec.parts)for(const c of p.shapes)for(const e of [c.a,c.b])for(const sign of [-1,1])bounds.expandByPoint(new V(...e).addScalar(sign*(c.r+.0035)))
 if(large){
  const center=bounds.getCenter(new V()).multiplyScalar(1.55)
  const size=bounds.getSize(new V()).subScalar(.007).multiplyScalar(1.55).addScalar(.007)
  bounds.setFromCenterAndSize(center,new V(...size.toArray().map(v=>Math.round(v*1000+1e-7)/1000)))
 }
 const box=new T.Box3().setFromObject(group),scale=bounds.getSize(new V()).divide(box.getSize(new V()))
 for(const m of group.children)m.geometry.translate(...box.getCenter(new V()).negate()).scale(...scale).translate(...bounds.getCenter(new V()))
 return group
}


export const measure=model=>new T.Box3().setFromObject(model).getSize(new V()).toArray().map(x=>+(x*100).toFixed(3)).join(" × ")
