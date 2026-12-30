// Optional developer-only test: Node.js + Playwright + Chromium.
// Uses a simulated microphone, not real Windows hardware.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
 const context=await browser.newContext({permissions:['microphone']});
 const page=await context.newPage();const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 try{
  await page.goto(process.env.JIWA_TEST_URL||'http://127.0.0.1:8765');
  await page.locator('#start').click();
  await page.waitForFunction(()=>document.querySelector('#sessionStatus').textContent==='Session active');
  await page.locator('#command').fill('What’s the time?');
  await page.locator('#form button[type=submit]').click();
  await page.waitForFunction(()=>document.querySelector('#messages').innerText.includes('The time is'));
  await page.getByRole('button',{name:'Calculator',exact:true}).click();
  await page.waitForFunction(()=>!document.querySelector('#approvalBox').hidden);
  assert.match(await page.locator('#approvalText').textContent(),/calculator/);
  await page.locator('#cancel').click();
  await page.waitForFunction(()=>document.querySelector('#messages').innerText.includes('Action cancelled'));
  await page.locator('#micStart').click();
  await page.waitForFunction(()=>document.querySelector('#micStatus').textContent==='Recording');
  await page.waitForTimeout(800);
  await page.locator('#micStop').click();
  await page.waitForFunction(()=>document.querySelector('#micStatus').textContent==='Clip ready');
  assert.equal(await page.locator('#audioPreview').isVisible(),true);
  await page.locator('#discardAudio').click();
  await page.waitForFunction(()=>document.querySelector('#micStatus').textContent==='Off');
  await page.locator('#stop').click();
  await page.waitForFunction(()=>document.querySelector('#activity').textContent==='Session stopped');
  assert.equal(await page.locator('#micStart').isDisabled(),true);
  assert.equal(await page.locator('#screenStart').isDisabled(),true);
  assert.deepEqual(errors,[]);
  console.log('PASS: Chromium UI start, local time, approval preview/cancel, simulated microphone record/stop/review/discard (V3), and session stop. No provider calls.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
