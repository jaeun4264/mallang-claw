import * as T from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {FINGER_PATH} from '../src/claw/sim.ts'
import {MACHINE} from '../src/config/balance.ts'
const {ceilingY:H,baseY:B,binY:BIN}=MACHINE,R0=H-1.25

function finger(){
 const curve=new T.CatmullRomCurve3(FINGER_PATH.map(([x,y])=>new T.Vector3(x,y,0)),false,'catmullrom',.42)
 const pos=[],ix=[],N=40,R=16
 for(let i=0;i<=N;i++){
  const t=i/N,p=curve.getPoint(t),v=curve.getTangent(t)
  const w=.0065+.0095*T.MathUtils.smoothstep(t,.4,.77)-.007*T.MathUtils.smoothstep(t,.92,1)
  const round=x=>Math.sign(x)*Math.abs(x)**.62
  for(let j=0;j<R;j++){
   const a=j*2*Math.PI/R,d=.004*round(Math.cos(a))
   pos.push(p.x-v.y*d,p.y+v.x*d,w*round(Math.sin(a)))
   const k=i*R+j,b=i*R+(j+1)%R
   if(i<N)ix.push(k,b,k+R,b,b+R,k+R)
  }
 }
 for(let j=1,e=N*R;j<R-1;j++)ix.push(0,j+1,j,e,e+j,e+j+1)
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setIndex(ix);g.computeVertexNormals()
 return g
}
export function hardware(id){
 const group=new T.Group()
 const mat=(color,metalness=0,roughness=.31)=>new T.MeshStandardMaterial({color,metalness,roughness})
 const red=mat('#E4533D'),cream=mat('#FFF4E0'),metal=mat('#e2e6ed',.88,.21),dark=mat('#22364a')
 const parts=new Map()
 function add(m,g,name='frame'){
  const key=name+'_'+m.id
  if(!parts.has(key))parts.set(key,{m,name,geos:[]})
  parts.get(key).geos.push(g.index?g.toNonIndexed():g)
 }
 const box=(m,x,y,z,w,h,d,name,r=.009)=>add(m,new RoundedBoxGeometry(w,h,d,1,Math.min(r,w*.45,h*.45,d*.45)).translate(x,y,z),name)
 const ball=(m,x,y,z,r,name)=>add(m,new T.SphereGeometry(r,14,8).translate(x,y,z),name)
 const cyl=(m,x,y,z,r,h,name)=>add(m,new T.CylinderGeometry(r,r,h,24).translate(x,y,z),name)
 if(id==='claw_finger')return new T.Mesh(finger(),metal)
 if(id==='claw_head'){
  add(red,new T.SphereGeometry(.036,28,16).scale(1,.77,1).translate(0,.012,0))
  cyl(red,0,.007,0,.036,.017)
  cyl(metal,0,-.003,0,.038,.006)
  cyl(metal,0,-.019,0,.029,.026)
  cyl(red,0,-.023,0,.03,.005)
  cyl(metal,0,.039,0,.008,.009)
  add(metal,new T.TorusGeometry(.0055,.0015,8,20).translate(0,.048,0))
  for(let i=0;i<3;i++){
   const a=Math.PI/2+i*2*Math.PI/3
   add(metal,new T.BoxGeometry(.011,.012,.015).translate(.031,-.03,0).rotateY(a))
   add(red,new T.BoxGeometry(.005,.006,.016).translate(.034,-.033,0).rotateY(a))
  }
 }else{
  for(const s of [-1,1])for(const t of [-1,1]){
   box(red,s*.477,(H-.03)/2,t*.387,.034,H+.03,.034)
   box(metal,s*.477,(H-.03)/2,t*.402,.012,H+.02,.004)
  }
  box(dark,0,B+.036,0,1.008,.072,.825)
  box(red,.167,(B+.028)/2,0,.654,-B-.088,.808)
  box(red,-.462,(B+.028)/2,0,.064,-B-.088,.808)
  box(red,-.295,-.09,.387,.27,.12,.034)
  box(red,-.295,(B+.058+BIN)/2,0,.27,BIN-B-.058,.808)
  box(metal,0,-.04,.405,.99,.02,.015)
  for(const x of [-.44,-.15])box(cream,x,(BIN-.15)/2,.406,.018,-BIN-.116,.016)
  for(const y of [-.14,BIN-.01])box(cream,-.295,y,.406,.29,.018,.016)
  box(cream,.14,-.11,.485,.66,.067,.187,undefined,.02)
  cyl(dark,-.03,-.073,.49,.045,.012)
  cyl(metal,-.03,-.036,.49,.008,.072,'stick')
  ball(red,-.03,.002,.49,.025,'stick')
  cyl(metal,.284,-.071,.49,.055,.014)
  cyl(red,.284,-.058,.49,.042,.021,'button')
  box(dark,.293,-.325,.406,.134,.16,.013)
  box(metal,.293,-.311,.414,.092,.08,.008)
  box(dark,.293,-.311,.42,.012,.058,.006)
  for(let i=0;i<5;i++)box(dark,.012,-.304-.019*i,.405,.118,.008,.007)
  box(red,0,1.35+R0,0,1.03,.2,.854,'roof',.034)
  box(metal,0,1.262+R0,.426,.984,.015,.01,'roof')
  box(cream,0,1.355+R0,.428,.81,.134,.018,'roof')
  const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=160
  const c=canvas.getContext('2d')
  c.fillStyle='#FFF4E0';c.fillRect(0,0,1024,160)
  c.font='900 119px "Malgun Gothic",sans-serif';c.textAlign='center';c.textBaseline='middle'
  c.fillStyle='#22364a';c.fillText('말랑 뽑기방',516,88)
  c.fillStyle='#E4533D';c.fillText('말랑 뽑기방',512,83)
  for(const x of [92,932]){
   c.beginPath()
   for(let i=0;i<10;i++){
    const a=i*Math.PI/5,r=i%2?22:48
    c.lineTo(x+Math.sin(a)*r,80-Math.cos(a)*r)
   }
   c.fill()
  }
  const sign=mat('#ffffff');sign.map=new T.CanvasTexture(canvas);sign.map.colorSpace=T.SRGBColorSpace
  add(sign,new T.BoxGeometry(.784,.122,.002).translate(0,1.355+R0,.438),'roof')
  for(const x of [-.454,.454])for(let i=0;i<3;i++)ball(cream,x,1.302+R0+.052*i,.429,.018,'roof')
 }
 for(const {m,name,geos} of parts.values()){
  const o=new T.Mesh(mergeGeometries(geos),m)
  o.name=name+'_'+group.children.length;group.add(o)
 }
 return group
}
