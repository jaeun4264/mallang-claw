import * as T from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {BOXES} from '../src/config/balance.ts'
import {doll} from './plush-glb.js'

const trim={common:'#FFF4E0',rare:'#7CC6B2',legend:'#F9C846'}
const radius=.0025, wall=.001
const rect=(w,h,base)=>[-w/2+.0065,-h/2+.0065,w-.013,h-.0065-base,.011]

// 한 장에 앞, 옆, 뒤, 위를 인쇄한다. 아래는 측면 무늬를 공유한다.
function print(spec,w,h,d,band){
 const cv=document.createElement('canvas')
 cv.width=cv.height=1024
 const c=cv.getContext('2d'),{main,belly,accent}=spec.colors
 const edge=trim[spec.rarity],ink='#362639'
 const rounded=(args,color)=>{
  c.beginPath();c.roundRect(...args);c.fillStyle=color;c.fill()
 }
 const sparkle=(x,y,r,color)=>{
  c.beginPath()
  for(let i=0;i<8;i++){
   const a=i*Math.PI/4,k=i%2?r*.36:r
   c.lineTo(x+k*Math.cos(a),y+k*Math.sin(a))
  }
  c.closePath();c.fillStyle=color;c.fill()
 }
 const title=(name,y,size,max)=>{
  c.fillStyle=ink;c.textAlign='center';c.textBaseline='middle'
  c.font='900 100px "Malgun Gothic",sans-serif'
  c.save();c.translate(0,y);c.scale(size/100,size/100)
  c.lineWidth=3;c.strokeStyle=ink
  c.strokeText(name,0,0,max*100/size);c.fillText(name,0,0,max*100/size);c.restore()
 }
 for(const [i,W,H] of [[0,w,h],[1,d,h],[2,w,h],[3,w,d]]){
  c.save();c.translate(i%2*512,Math.floor(i/2)*512)
  c.beginPath();c.rect(0,0,512,512);c.clip()
  c.translate(256,256);c.scale(504/W,504/H)
  rounded([-W,-H,2*W,2*H,0],main)
  c.globalAlpha=.62
  for(let j=-8;j<=8;j++)for(let k=-6;k<=6;k++){
   const x=(k+(j%2)*.5)*.019,y=j*.014
   if((j+k)%2)sparkle(x,y,.004,belly)
   else rounded([x-.0016,y-.0016,.0032,.0032,.0016],belly)
  }
  c.globalAlpha=1
  if(i===0||i===3){
   const [x,y,a,b,r]=rect(W,H,i===0?band:.0065)
   rounded([x-.003,y-.003,a+.006,b+.006,r+.003],edge)
   c.lineWidth=.0007;c.strokeStyle=ink;c.globalAlpha=.48;c.stroke();c.globalAlpha=1
   if(i===0){
    rounded([-W,H/2-band+.001,W*2,band,0],edge)
    title(spec.name,H/2-band*.52,band*.61,W*.71)
    for(const s of [-1,1])sparkle(s*W*.415,H/2-band*.53,.004,accent)
   }
  }else{
   const R=Math.min(W,H)*.31
   rounded([-R,-R*1.18,2*R,2*R,R],edge)
   c.strokeStyle=ink;c.lineWidth=.0008;c.setLineDash([.002,.0015]);c.stroke();c.setLineDash([])
   for(const s of [-1,1]){
    rounded([R*(s*.38-.082),-R*.41,R*.164,R*.23,R*.082],ink)
    rounded([R*(s*.56-.15),-R*.06,R*.3,R*.16,R*.08],'#ff9285')
   }
   c.beginPath();c.arc(0,-R*.17,R*.19,.1,Math.PI-.1);c.lineWidth=.0015;c.stroke()
   rounded([-W*.45,H*.19,W*.9,H*.21,H*.105],edge)
   title(i===2?spec.name:'말랑',H*.29,H*.122,W*.74)
  }
  c.restore()
 }
 // 안감용 단색 견본
 c.fillStyle='#fff7e6';c.fillRect(742,742,52,52)
 const tex=new T.CanvasTexture(cv);tex.colorSpace=T.SRGBColorSpace
 return tex
}

export function packageModel(id){
 const spec=BOXES.find(d=>d.id===id)
 const [w,h,d]=spec.box.half.map(v=>Math.round(v*2000)/1000)
 const band=Math.min(.019,h*.17)
 const paper=[],film=[]
 function panel(g,cell,inside){
  const {uv,normal}=g.attributes
  for(let i=0;i<uv.count;i++){
   if(inside){
    uv.setXY(i,.75,.25)
    normal.setXYZ(i,-normal.getX(i),-normal.getY(i),-normal.getZ(i))
   }else uv.setXY(i,(cell%2*512+4+504*uv.getX(i))/1024,1-(Math.floor(cell/2)*512+4+504*(1-uv.getY(i)))/1024)
  }
  if(inside)for(const a of Object.values(g.attributes)){
   for(let j=0;j<a.count;j+=3){
    const k=j*a.itemSize
    for(let l=k;l<k+a.itemSize;l++){
     const next=l+a.itemSize
     ;[a.array[l],a.array[next]]=[a.array[next],a.array[l]]
    }
   }
  }
  paper.push(g)
 }
 for(const t of [0,wall]){
  const shell=new RoundedBoxGeometry(w-2*t,h-2*t,d-2*t,1,radius-t)
  for(const [side,cell] of [1,1,3,1,0,2].entries()){
   const g=new T.BufferGeometry()
   for(const [name,a] of Object.entries(shell.attributes)){
    const n=a.itemSize,start=side*54*n,data=a.array.slice(start,start+54*n)
    if(cell===0||cell===3)g.setAttribute(name,new T.Float32BufferAttribute([...data.slice(0,24*n),...data.slice(30*n)],n))
    else g.setAttribute(name,new T.Float32BufferAttribute(data,n))
   }
   panel(g,cell,t)
  }
 }
 for(const top of [false,true]){
  const H=top?d:h,Z=(top?h:d)/2
  const [x,y,a,b,r]=rect(w,H,top?.0065:band)
  const aperture=new T.Shape()
  for(let i=0;i<4;i++)for(let j=0;j<=4;j++){
   const angle=(i+j/4)*Math.PI/2
   const px=(i===0||i===3?1:-1)*(a/2-r)+r*Math.cos(angle),py=-y-(i<2?r:b-r)+r*Math.sin(angle)
   if(i+j===0)aperture.moveTo(px,py)
   else aperture.lineTo(px,py)
  }
  aperture.closePath()
  const place=(g,z)=>g.translate(0,0,z).rotateX(top?-Math.PI/2:0)
  const X=w/2-radius,Y=H/2-radius
  const frame=new T.Shape().moveTo(-X,-Y).lineTo(X,-Y).lineTo(X,Y).lineTo(-X,Y).closePath()
  frame.holes.push(aperture)
  for(const t of [0,wall]){
   const g=new T.ShapeGeometry(frame).toNonIndexed(),{position:p,uv}=g.attributes
   for(let i=0;i<p.count;i++)uv.setXY(i,.5+p.getX(i)/w,.5+p.getY(i)/H)
   panel(place(g,Z-t),top?3:0,t)
  }
  const rim=new T.ExtrudeGeometry(aperture,{depth:wall,bevelEnabled:false})
  const sides=rim.groups[1]
  const cut=new T.BufferGeometry()
  for(const [name,v] of Object.entries(rim.attributes))cut.setAttribute(name,new T.Float32BufferAttribute(v.array.slice(sides.start*v.itemSize),v.itemSize))
  panel(place(cut,Z-wall),0,true)
  film.push(place(new T.ExtrudeGeometry(aperture,{depth:.00015,bevelEnabled:false}),Z-.0008))
 }
 const group=doll(id)
 for(const m of group.children)m.geometry.rotateY(spec.box.yaw)
 const box=new T.Box3().setFromObject(group,true),size=box.getSize(new T.Vector3())
 const scale=Math.min((w-.005)/size.x,(h-.005)/size.y,(d-.005)/size.z)
 const move=box.getCenter(new T.Vector3()).negate()
 const lift=Math.min(band*.3,(h-size.y*scale)/2-.002)
 const drop=id==='frog'?.004:id==='dino'?.003:0
 for(const m of group.children)m.geometry.translate(...move).scale(scale,scale,scale).translate(0,lift-drop,0)
 group.add(new T.Mesh(mergeGeometries(paper),new T.MeshStandardMaterial({map:print(spec,w,h,d,band),roughness:.64})),
  new T.Mesh(mergeGeometries(film),new T.MeshStandardMaterial({transparent:true,opacity:.15,roughness:.1})))
 return group
}
