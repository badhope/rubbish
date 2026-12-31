import { chromium } from 'playwright'
import { readFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
const BASE='https://rubbish.argjiemi.cn', OUT='/home/user/Doubao/chats/38460749624144642/si6-product-2198'
mkdirSync(OUT,{recursive:true})
const accounts=readFileSync('/home/user/.doubao/agent_mode/workspace/memory-hub/personal/accounts.md','utf8')
const m=accounts.match(/站点用户 `bigbad`[^\n]*?密码 `([^`]+)`/)
const exe='/home/user/.doubao/agent_mode/workspace/pw-browsers/chromium_headless_shell-1260/chrome-headless-shell-linux64/chrome-headless-shell'
const b=await chromium.launch({headless:true,executablePath:exe})
async function login(viewport){
  const c=await b.newContext({viewport,locale:'zh-CN',ignoreHTTPSErrors:true})
  const p=await c.newPage()
  await p.goto(BASE+'/login',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(1000)
  const acc=p.getByRole('button',{name:/全部接受/}); if(await acc.count()) await acc.click()
  await p.getByLabel(/用户名或邮箱/).fill('bigbad'); await p.getByLabel(/^密码$/).fill(m[1]); await p.getByRole('button',{name:/^登录$/}).click()
  await p.waitForTimeout(2300)
  return {c,p}
}
const errors=[]
const {c:dc,p:dp}=await login({width:1440,height:1000})
dp.on('console',x=>{if(x.type()==='error') errors.push(x.text().slice(0,160))}); dp.on('pageerror',e=>errors.push(String(e).slice(0,160)))
dp.on('dialog',d=>d.accept())
await dp.goto(BASE+'/write',{waitUntil:'domcontentloaded'}); await dp.waitForTimeout(3000)
const before=await dp.locator('#work-title').inputValue()
console.log('draft before:',JSON.stringify(before.slice(0,25)))
if(before.trim()){
  await dp.getByRole('button',{name:'清空草稿',exact:true}).first().click(); await dp.waitForTimeout(600)
  const dlg=dp.locator('[role=alertdialog]').filter({hasText:'清空当前草稿'}).first()
  console.log('dialog visible',await dlg.count())
  await dlg.getByRole('button',{name:'清空草稿',exact:true}).click(); await dp.waitForTimeout(2000)
}
const after=await dp.locator('#work-title').inputValue()
const bodyAfter=await dp.locator('.ProseMirror, [contenteditable="true"]').first().innerText().catch(()=>'')
await dp.reload({waitUntil:'domcontentloaded'}); await dp.waitForTimeout(2800)
const reloadVal=await dp.locator('#work-title').inputValue()
console.log('draft after/reload:',JSON.stringify(after),JSON.stringify(reloadVal),'body:',JSON.stringify(bodyAfter.slice(0,20)))
await dp.screenshot({path:resolve(OUT,'04-write-blank-after-clear.png')})
await dp.goto(BASE+'/studio/works',{waitUntil:'domcontentloaded'}); await dp.waitForTimeout(2800)
const proc=dp.getByRole('button',{name:'处理',exact:true})
console.log('studio 处理 count:',await proc.count())
await dp.screenshot({path:resolve(OUT,'05-studio-works-desktop.png')})
const {c:mc,p:mp}=await login({width:390,height:844})
await mp.goto(BASE+'/studio/works',{waitUntil:'domcontentloaded'}); await mp.waitForTimeout(2800)
console.log('mobile 处理稿件 count:',await mp.getByRole('button',{name:'处理稿件',exact:true}).count())
const tabs=await mp.locator('[role=tablist]').first().evaluate(el=>({scrollW:el.scrollWidth,clientW:el.clientWidth}))
console.log('mobile tabs',tabs)
await mp.screenshot({path:resolve(OUT,'06-studio-works-mobile.png')})
await dp.goto(BASE+'/reading-groups',{waitUntil:'domcontentloaded'}); await dp.waitForTimeout(2200)
await dp.getByRole('button',{name:/^我的小组/}).click(); await dp.waitForTimeout(500)
console.log('mine after cleanup:',(await dp.locator('[aria-label="小组列表"]').innerText()).replace(/\s+/g,' ').slice(0,80))
console.log('errors',errors)
await b.close()
