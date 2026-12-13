import {createServer} from 'vite'
import {chromium} from 'playwright-core'
import {mkdirSync} from 'node:fs'
const server=await createServer({server:{port:5182,strictPort:true,watch:null}})
await server.listen()
let browser
try{
 browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']})
 const page=await browser.newPage({viewport:{width:1100,height:800}})
 const dir='captures/models/'
 mkdirSync(dir,{recursive:true})
 page.on('console',m=>{if(m.type()==='error'||m.text().includes('.glb'))console.log(m.text())})
 page.on('pageerror',console.error)
 const base=server.resolvedUrls.local[0]
 await page.route('**/studio',r=>r.fulfill({contentType:'text/html',body:'<body style="margin:0"></body>'}))
 await page.goto(base+'studio')
 await page.evaluate(async()=>{
  const T=await import('/node_modules/three/build/three.module.js')
  const {DollView,loadDollAssets}=await import('/src/models/dollMesh.ts')
  const assets=await loadDollAssets(()=>{})
  const scene=new T.Scene(),renderer=new T.WebGLRenderer({antialias:true})
  renderer.setSize(1100,460)
  document.body.append(renderer.domElement)
  scene.background=new T.Color('#deebe9')
  const cam=new T.OrthographicCamera(-5,5,2.09,-2.09,.01,50);cam.position.z=10
  scene.add(new T.HemisphereLight(0xfff9ef,0xffe4df,1.72))
  const sun=new T.DirectionalLight(0xfff9ee,2.05);sun.position.set(-3,6,4);scene.add(sun)
  const pivots=[]
  let i=0
  for(const id of ['bear','bunny','loafcat','penguin','whale','elephant','dino','octopus','frog','star']){
   const asset=assets.get(id)
   if(asset.layers.length!==2)throw Error(id+' fallback')
   const doll=new DollView(asset);doll.rest()
   const box=new T.Box3()
   for(const l of asset.layers){l.geo.computeBoundingBox();box.union(l.geo.boundingBox)}
   const pivot=new T.Group()
   const center=box.getCenter(new T.Vector3()),size=box.getSize(new T.Vector3())
   const k=1.83/Math.max(...size.toArray())
   pivot.position.set(i%5*2-4,i<5?1:-1,0)
   // 분리 바인딩 뼈에 전시 변환을 적용한다.
   pivots.push(angle=>{
    const mat=new T.Matrix4().makeRotationY(angle).premultiply(new T.Matrix4().makeRotationX(.14)).scale(new T.Vector3(k,k,k)).setPosition(pivot.position)
    asset.spec.parts.forEach((p,j)=>doll.bones[j].matrixWorld.copy(mat).multiply(new T.Matrix4().makeTranslation(new T.Vector3(...p.joint).sub(center))))
   })
   doll.group.children.forEach(m=>m.frustumCulled=false)
   scene.add(doll.group);i++
  }
  window.renderView=a=>{pivots.forEach(f=>f(a));renderer.render(scene,cam)}
 })
 for(const [name,a] of [['front',0],['side',1.23]]){
  await page.evaluate(a=>window.renderView(a),a)
  await page.locator('canvas').screenshot({path:dir+name+'.png'})
 }
 if(!process.argv.includes('--preview')){
  await page.goto(base+'?debug&seed=42')
  await page.waitForFunction(()=>window.__game?.ready&&!document.querySelector('#loading'),null,{timeout:90000})
  await page.evaluate(()=>{document.querySelector('#ui').style.display='none';__game.step(1)})
  await page.screenshot({path:dir+'game.png'})
  console.log(await page.evaluate(()=>{
   const g=__game
   for(const d of g.dolls().sort((a,b)=>b.parts[0].pos.y-a.parts[0].pos.y)){
    if(!g.api.startRound())break
    g.aimAt(d.uid,'torso');g.api.drop()
    for(let i=0;i<140;i++){
     g.step(.1)
     if(g.state().held&&g.state().phase==='lift'){g.step(.35);return [g.stats(),g.state().held,g.state().heldPart]}
     if(g.state().phase==='idle')break
    }
   }
   return g.stats()
  }))
  await page.waitForTimeout(700)
  await page.screenshot({path:dir+'lift.png'})
  await page.evaluate(()=>__game.step(.95))
  await page.waitForTimeout(850)
  await page.screenshot({path:dir+'raised.png'})
  await page.evaluate(()=>__game.api.setView('top'))
  await page.waitForTimeout(2800)
  await page.screenshot({path:dir+'top.png'})
 }
}finally{await browser?.close();await server.close()}
