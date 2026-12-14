import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {DOLLS} from '../src/config/balance.ts'
import {Vector3} from 'three'

// UV 경계와 극점에서 중복된 점을 합쳐 닫힌 면과 방향을 검사한다.
const ids=[...DOLLS.flatMap(d=>[d.id,'big_'+d.id,'box_'+d.id]),'claw_head','claw_finger','cabinet']
for(const id of ids){
 const b=readFileSync('models-glb/'+id+'.glb')
 const end=20+b.readUInt32LE(12)
 const doc=JSON.parse(b.toString('utf8',20,end))
 assert.equal(doc.asset.version,'2.0')
 if(/^(big|box)_/.test(id)){
  const box=id.startsWith('box_')
  assert.equal(doc.materials.length,box?4:2)
  assert(!doc.nodes.some(n=>n.matrix||n.rotation||n.scale||n.translation))
  const tri=doc.meshes.flatMap(m=>m.primitives).reduce((s,p)=>s+doc.accessors[p.indices??p.attributes.POSITION].count/3,0)
  assert(tri<=(box?4000:8000))
  if(box){
   const film=doc.materials.find(m=>m.alphaMode==='BLEND').pbrMetallicRoughness
   assert.equal(film.baseColorFactor[3],.15)
   assert.equal(film.roughnessFactor,.1)
  }
  for(const im of doc.images){
   const pos=end+8+(doc.bufferViews[im.bufferView].byteOffset??0)
   assert.equal(im.mimeType,'image/png')
   assert(b.readUInt32BE(pos+16)<=1024&&b.readUInt32BE(pos+20)<=1024)
  }
 }
 assert(!doc.skins&&!doc.animations&&!doc.cameras&&!doc.extensionsRequired)
 for(const im of doc.images??[])assert(im.bufferView!==undefined&&!im.uri)
 function data(i){
  const a=doc.accessors[i],v=doc.bufferViews[a.bufferView]
  const Type={5126:Float32Array,5125:Uint32Array,5123:Uint16Array,5121:Uint8Array}[a.componentType]
  assert(!v.byteStride||v.byteStride===12)
  return new Type(b.buffer,b.byteOffset+end+8+(v.byteOffset??0)+(a.byteOffset??0),a.count*(a.type==='VEC3'?3:1))
 }
 for(const mesh of doc.meshes)for(const p of mesh.primitives){
  const pos=data(p.attributes.POSITION),normal=data(p.attributes.NORMAL)
  const ix=p.indices===undefined?Array.from({length:pos.length/3},(_,i)=>i):data(p.indices)
  const edges=new Map()
  let flipped=0
  for(let i=0;i<ix.length;i+=3){
   const tri=[ix[i],ix[i+1],ix[i+2]]
   const [a,b,c]=tri.map(k=>new Vector3().fromArray(pos,k*3))
   const face=b.clone().sub(a).cross(c.clone().sub(a))
   const n=tri.reduce((s,k)=>s.add(new Vector3().fromArray(normal,k*3)),new Vector3())
   if(face.dot(n)<=0)flipped++
   const keys=[a,b,c].map(v=>v.toArray().map(x=>Math.round(x*1e7)).join(','))
   for(let j=0;j<3;j++){
    const x=keys[j],y=keys[(j+1)%3],key=x<y?x+' '+y:y+' '+x
    edges.set(key,(edges.get(key)??0)+(x<y?1:-1))
   }
  }
  const open=[...edges.values()].filter(Boolean).length
  if(open||flipped){console.error(id,mesh.name,{open,flipped});process.exitCode=1}
 }
}
if(!process.exitCode)console.log('GLB '+ids.length+'종 검사 통과')
