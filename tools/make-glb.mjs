import {createServer} from 'vite'
import {chromium} from 'playwright-core'
import {writeFileSync} from 'node:fs'
import {DOLLS} from '../src/config/balance.ts'
const server=await createServer({server:{port:5182,strictPort:true,watch:null}})
await server.listen()
let browser
try{
 browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']})
 const page=await browser.newPage()
 page.on('console',m=>{if(m.type()==='error')console.log(m.text())})
 await page.route('**/studio',r=>r.fulfill({contentType:'text/html',body:'<body></body>'}))
 await page.goto(server.resolvedUrls.local[0]+'studio')
 await page.exposeFunction('saveModel',(name,b64)=>writeFileSync('models-glb/'+name+'.glb',Buffer.from(b64,'base64')))
 const ids=DOLLS.map(d=>d.id)
 if(!process.argv.includes('--dolls'))ids.push('cabinet','claw_head','claw_finger')
 const only=process.argv.find(a=>a.startsWith('--only='))?.slice(7).split(',')
 if(only)ids.splice(0,ids.length,...only)
 const report=await page.evaluate(async ids=>{
  const {GLTFExporter}=await import('/node_modules/three/examples/jsm/exporters/GLTFExporter.js')
  const {doll,measure}=await import('/tools/plush-glb.js')
  const rows=[]
  for(const id of ids){
   const model=id.startsWith('claw')||id==='cabinet'?(await import('/tools/hardware-glb.js')).hardware(id):doll(id)
   const data=await new GLTFExporter().parseAsync(model,{binary:true})
   const json=JSON.parse(new TextDecoder().decode(data.slice(20,20+new DataView(data).getUint32(12,true))))
   const triangles=json.meshes.flatMap(m=>m.primitives).reduce((s,p)=>s+json.accessors[p.indices??p.attributes.POSITION].count/3,0)
   const materials=json.materials.length
   if(triangles>({cabinet:20000,claw_finger:1500}[id]??4000)||materials>({cabinet:5,claw_finger:1}[id]??2))throw Error(id+' '+triangles+' '+materials)
   rows.push([id,measure(model),triangles,materials])
   const reader=new FileReader()
   await new Promise(resolve=>{reader.onload=resolve;reader.readAsDataURL(new Blob([data]))})
   await window.saveModel(id,reader.result.split(',')[1])
  }
  return rows
 },ids)
 console.table(report)
 if(!only)writeFileSync('models-glb/README.md','# 말랑 뽑기방 모델\n\n게임 폴더에서 `node tools/make-glb.mjs`로 다시 생성합니다. 같은 이름의 GLB를 덮어씁니다.\n\n| 파일 | 가로 × 높이 × 깊이 (cm) | 삼각형 | 재질 |\n|---|---|---:|---:|\n'+report.map(([id,...rest])=>'| '+id+'.glb | '+rest.join(' | ')+' |').join('\n')+'\n')
}finally{await browser?.close();await server.close()}
