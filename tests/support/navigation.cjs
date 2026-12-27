// 同时覆盖直达入口、折叠分组和当前页的键盘语义。
const assert=require('node:assert/strict')
module.exports=async function navigate(page,hash){
 const link=page.locator('#nav a[href="'+hash+'"]')
 await link.waitFor({state:'attached'})
 const group=page.locator('#nav details').filter({has:page.locator('a[href="'+hash+'"]')})
 if(await group.count()&&await group.getAttribute('open')===null)await group.locator('summary').press('Enter')
 await link.click()
 await page.locator('main[aria-busy="false"][data-route="'+hash.slice(1)+'"]').waitFor()
 await page.locator('#nav a[aria-current=page][href="'+hash+'"]').waitFor()
 assert.ok(await page.locator('#nav details[open]').count()<=1)
 assert.equal(await page.locator('#nav a[aria-current]').count(),1)
}
