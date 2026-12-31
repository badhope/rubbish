import { chromium } from 'playwright'
import { readFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
const BASE='https://rubbish.argjiemi.cn', OUT='/home/user/Doubao/chats/38460749624144642/si6-product-2198'
mkdirSync(OUT,{recursive:true})
const accounts=readFileSync('/home/user/.doubao/agent_mode/workspace/memory-hub/personal/accounts.md','utf8')
const m=accounts.match(/站点用户 `bigbad`[^\n]*?密码 `([^`]+)`/)
if(!m) throw new Error('no creds')
const b=await chromium.launch({headless:true,executablePath:'/home/user/.doubao/agent_mode/workspace/pw-browsers/chromium_headless_shell-1260/chrome-headless-shell-linux64/chrome-headless-shell'})
const c=await b.newContext({viewport:{width:1440,height:1000},locale:'zh-CN',ignoreHTTPSErrors:true})
const p=await c.newPage(); const errors=[]
p.on('console',x=>{if(x.type()==='error') errors.push('CONSOLE '+x.text().slice(0,200))})
p.on('pageerror',e=>errors.push('PAGEERR '+String(e).slice(0,200)))
p.on('response',r=>{if(r.status()>=500) errors.push(`HTTP ${r.status()} ${r.url()}`)})
p.on('dialog',d=>d.accept())
const shot=async(name)=>p.screenshot({path:resolve(OUT,name),fullPage:false})
try {
  await p.goto(BASE+'/login',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(1200)
  const acc=p.getByRole('button',{name:/全部接受/}); if(await acc.count()){await acc.click();await p.waitForTimeout(300)}
  await p.getByLabel(/用户名或邮箱/).fill('bigbad'); await p.getByLabel(/^密码$/).fill(m[1]); await p.getByRole('button',{name:/^登录$/}).click()
  await p.waitForTimeout(2500)
  console.log('login',p.url())

  // ===== Reading groups =====
  await p.goto(BASE+'/reading-groups',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(2800)
  await p.getByRole('button',{name:/^我的小组/}).click()
  await p.getByLabel('小组名字').fill('验收临时私密共读')
  await p.getByLabel('小组简介').fill('用于验证私密小组、作品绑定与讨论，验收后解散')
  await p.getByLabel('小组可见范围').selectOption('private')
  await p.getByRole('button',{name:'创建小组',exact:true}).click()
  await p.waitForTimeout(2000)
  const created=await p.locator('[aria-label="小组详情"]').innerText()
  if(!created.includes('验收临时私密共读')||!created.includes('私密小组')) throw new Error('private group create/detail failed: '+created.slice(0,200))
  console.log('created private group ok')
  await shot('01-reading-group-created.png')

  // reload and find in "我的小组"
  await p.reload({waitUntil:'domcontentloaded'}); await p.waitForTimeout(3000)
  await p.getByRole('button',{name:/^我的小组/}).click(); await p.waitForTimeout(600)
  const myListBtn=p.locator('[aria-label="小组列表"] button').filter({hasText:'验收临时私密共读'}).first()
  if(!(await myListBtn.count())) throw new Error('private group missing after reload')
  await myListBtn.click(); await p.waitForTimeout(1200)
  console.log('private group visible in mine after reload')

  // search & bind work
  await p.getByLabel('搜索要共读的作品').fill('冬天起床')
  await p.getByLabel('搜索要共读的作品').press('Enter')
  await p.waitForTimeout(2200)
  const bindBtn=p.locator('[aria-label="小组详情"] li button',{hasText:'绑定'}).first()
  if(!(await bindBtn.count())) throw new Error('work search returned no bindable result')
  const resultText=(await p.locator('[aria-label="小组详情"] li').first().innerText()).replace(/\s+/g,' ').slice(0,120)
  console.log('work search first result:',resultText)
  await bindBtn.click(); await p.waitForTimeout(2200)
  const afterBind=await p.locator('[aria-label="小组详情"]').innerText()
  if(!afterBind.includes('进度 0%')) throw new Error('work bind failed')
  console.log('work bound via search')

  // progress
  const prog=p.getByLabel(/冬天起床.*进度/).first(); await prog.fill('40')
  await p.getByRole('button',{name:'更新进度'}).first().click(); await p.waitForTimeout(1800)
  const afterProg=await p.locator('[aria-label="小组详情"]').innerText()
  if(!afterProg.includes('进度 40%')) throw new Error('progress update failed')
  console.log('progress 40% ok')

  // invite self to exercise endpoint
  await p.getByLabel('邀请成员用户名').fill('bigbad')
  await p.getByRole('button',{name:'邀请成员',exact:true}).click(); await p.waitForTimeout(1600)
  console.log('invite toast/body:',(await p.locator('[data-sonner-toast]').allInnerTexts()).join(' | '))

  // post
  await p.getByPlaceholder('分享一句读书笔记或讨论…').fill('验收测试发言：私密小组可见且可讨论。')
  await p.getByRole('button',{name:'发言',exact:true}).click(); await p.waitForTimeout(1800)
  const afterPost=await p.locator('[aria-label="小组详情"]').innerText()
  if(!afterPost.includes('验收测试发言')) throw new Error('group post failed')
  console.log('post ok')
  await shot('02-reading-group-bound-progress-post.png')

  // mobile screenshot
  await p.setViewportSize({width:390,height:844}); await p.waitForTimeout(500)
  await shot('03-reading-group-mobile.png')
  await p.setViewportSize({width:1440,height:1000}); await p.waitForTimeout(400)

  // delete group
  await p.getByRole('button',{name:'解散小组',exact:true}).click(); await p.waitForTimeout(1800)
  const afterDel=await p.locator('body').innerText()
  if(afterDel.includes('验收临时私密共读') && afterDel.includes('更新进度')) throw new Error('group delete may have failed')
  console.log('group deleted')

  // ===== Write draft clear =====
  await p.goto(BASE+'/write',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(3200)
  const titleBefore=await p.locator('#work-title').inputValue()
  console.log('draft before clear:',JSON.stringify(titleBefore.slice(0,30)))
  const clearBtn=p.getByRole('button',{name:'清空草稿',exact:true}).first()
  if(titleBefore.trim()){
    if(!(await clearBtn.count())) throw new Error('clear draft button missing')
    await clearBtn.click(); await p.waitForTimeout(600)
    const dlg=p.locator('[role=dialog]').filter({hasText:'清空当前草稿'}).first()
    await dlg.getByRole('button',{name:'清空草稿',exact:true}).click()
    await p.waitForTimeout(2000)
  }
  const titleAfter=await p.locator('#work-title').inputValue()
  if(titleAfter.trim()) throw new Error('draft title not cleared: '+titleAfter)
  await p.reload({waitUntil:'domcontentloaded'}); await p.waitForTimeout(3000)
  const titleReload=await p.locator('#work-title').inputValue()
  if(titleReload.trim()) throw new Error('draft restored after reload: '+titleReload)
  console.log('draft cleared and stays blank after reload')
  await shot('04-write-blank-after-clear.png')

  // ===== Studio works action affordance =====
  await p.goto(BASE+'/studio/works',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(3000)
  const processButtons=p.getByRole('button',{name:'处理',exact:true})
  console.log('studio works 处理 buttons:',await processButtons.count())
  if(!(await processButtons.count())) throw new Error('missing 处理 action for editable submissions')
  await shot('05-studio-works-desktop.png')
  await p.setViewportSize({width:390,height:844}); await p.waitForTimeout(700)
  await shot('06-studio-works-mobile.png')
  const tabs=await p.locator('[role=tablist]').first().evaluate(el=>({scrollW:el.scrollWidth,clientW:el.clientWidth}))
  console.log('mobile tabs',tabs)
  console.log('ERRORS',errors)
} catch(e) {
  console.error('FAILED',e.message)
  await shot('error-state.png').catch(()=>{})
  console.error('ERRORS',errors)
  process.exitCode=1
} finally { await b.close() }
