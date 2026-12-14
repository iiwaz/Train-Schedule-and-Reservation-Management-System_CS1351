import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
const out='phase3-ui-results';await mkdir(out,{recursive:true});
const base='http://127.0.0.1:5173';
const date=new Date(Date.now()+3*86400000).toISOString().slice(0,10);
const email='qa@example.invalid',pw='phase3-demo-password',train='RR-131';
const browser=await chromium.launch({headless:true});
const results=[];
async function setup(seed={},viewport={width:1280,height:900}){
 const ctx=await browser.newContext({viewport});
 await ctx.route('**/*',r=>r.request().url().startsWith(base+'/')?r.continue():r.abort());
 await ctx.addInitScript(seed=>{
   let data=structuredClone(seed);let online=true;const listeners=new Set();
   const read=p=>p.split('/').filter(Boolean).reduce((a,k)=>a?.[k],data)??null;
   const snapshot=p=>({val:()=>structuredClone(read(p)),exists:()=>read(p)!==null});
   function write(p,v){let keys=p.split('/').filter(Boolean),last=keys.pop(),cur=data;for(const key of keys)cur=cur[key]??={};cur[last]=structuredClone(v);
     for(const x of listeners)if(p===x.p||p.startsWith(x.p+'/')||x.p.startsWith(p+'/'))queueMicrotask(()=>x.cb(snapshot(x.p)));
   }
   window.__phase3Db={seq:0,read,write,snapshot,subscribe(p,cb){const x={p,cb};listeners.add(x);queueMicrotask(()=>cb(snapshot(p)));return()=>listeners.delete(x);}};
   Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>online});
   window.__phase3Network=v=>{online=v;window.dispatchEvent(new Event(v?'online':'offline'));};
 },seed);
 const p=await ctx.newPage();await p.goto(base);return {p,ctx};
}
async function check(p,locator){await locator.waitFor({state:'visible',timeout:10000});}
async function login(p,valid=true){await p.locator('input[type=email]').fill(email);await p.locator('input[type=password]').fill(valid?pw:'incorrect-password');await p.locator('button[type=submit]').click();if(valid)await check(p,p.getByRole('button',{name:'خروج',exact:true}));else await check(p,p.getByText('البريد الإلكتروني أو كلمة المرور غير صحيحة.',{exact:true}));}
async function form(p,{name='QA Passenger',mail=email,to='جدة',passengers='1'}={}){await p.locator('nav button').nth(1).click();await p.getByPlaceholder('أدخل الاسم الكامل').fill(name);await p.locator('input[type=email]').fill(mail);await p.locator('select').nth(0).selectOption('الرياض');await p.locator('select').nth(1).selectOption(to);await p.locator('input[type=date]').fill(date);await p.locator('select').nth(2).selectOption(passengers);}
const search=p=>p.getByRole('button',{name:'البحث عن رحلة'}).click();
async function dialog(p,action,part){const pending=p.waitForEvent('dialog');const clicking=action();const d=await pending;const msg=d.message();await d.accept();await clicking;assert.ok(msg.includes(part),msg);return msg;}
async function choose(p){await search(p);await p.getByRole('button',{name:'اختر ←',exact:true}).first().click();}
const confirm=p=>p.getByRole('button',{name:'تأكيد الحجز وإرسال التذكرة'}).click();
const goTickets=p=>p.locator('nav button').nth(2).click();
const seats=n=>({seats:{[date]:{[train]:n}}});
async function run(id,desc,seed,fn,viewport){const {p,ctx}=await setup(seed,viewport);try{const details=await fn(p);results.push({id,desc,status:'Pass',details:details??''});console.log('PASS',id,desc,details??'');}catch(e){results.push({id,desc,status:'Fail',details:String(e)});console.log('FAIL',id,desc,String(e));}finally{await p.screenshot({path:out+'/'+id+'.png',fullPage:true}).catch(()=>{});await ctx.close();}}
await run('F1a','Valid credentials',{},async p=>{await login(p);return 'Dashboard shown';});
await run('F1b','Invalid credentials',{},async p=>{await login(p,false);return 'Invalid credential message';});
await run('F2a','Complete booking form',{},async p=>{await login(p);await form(p);await search(p);assert.equal(await p.getByRole('button',{name:'اختر ←',exact:true}).count(),4);return 'Four journeys displayed';});
await run('F2b','Missing required name',{},async p=>{await login(p);await form(p,{name:''});return await dialog(p,()=>search(p),'يرجى تعبئة جميع الحقول');});
await run('F3a','Valid email',{},async p=>{await login(p);await form(p);await choose(p);await check(p,p.getByText('الرحلة المختارة',{exact:true}));return 'Confirmation step shown';});
await run('F3b','Malformed email',{},async p=>{await login(p);await form(p,{mail:'invalid-email'});return await dialog(p,()=>search(p),'يرجى إدخال بريد إلكتروني صحيح');});
await run('F4a','Different stations',{},async p=>{await login(p);await form(p);await search(p);await check(p,p.getByText(train,{exact:true}));return 'Journey displayed';});
await run('F4b','Identical stations',{},async p=>{await login(p);await form(p,{to:'الرياض'});return await dialog(p,()=>search(p),'محطة المغادرة والوصول لا يمكن أن تكون نفسها');});
await run('F5a','One seat available',seats(99),async p=>{await login(p);await form(p);await choose(p);await check(p,p.getByText('الرحلة المختارة',{exact:true}));return 'Booking confirmation enabled';});
await run('F5b','Zero seats available',seats(100),async p=>{await login(p);await form(p);await search(p);const button=p.getByRole('button',{name:'لا تكفي المقاعد',exact:true});await check(p,button);assert.equal(await button.isDisabled(),true);return 'Full journey disabled';});
await run('F6a','Online booking',{},async p=>{await login(p);await form(p);await choose(p);await confirm(p);await check(p,p.getByText(/تم حجز التذكرة بنجاح/));await goTickets(p);await check(p,p.getByText('QA Passenger',{exact:true}));return 'Ticket displayed in booked tickets';});
await run('F6b','Offline booking',{},async p=>{await login(p);await form(p);await choose(p);await p.evaluate(()=>window.__phase3Network(false));const msg=await dialog(p,()=>confirm(p),'Reservation saved locally');const pending=await p.evaluate(()=>JSON.parse(localStorage.getItem('rihal_pending_reservations')));assert.equal(pending.length,1);assert.ok(pending[0].data.enc);assert.equal(pending[0].data.passengerName,undefined);return msg;});
const record={passengerName:'QA Passenger',passengerEmail:email,from:'الرياض',to:'جدة',date,trainNumber:train,passengers:2,createdAt:Date.now(),status:'مؤكد',price:200,departureTime:'06:00',arrivalTime:'10:45',seatClass:'درجة ثانية'};
const booked={tickets:{'qa-user':{existing:record}},...seats(2)};
async function cancel(p){await goTickets(p);await p.getByRole('button',{name:'إلغاء',exact:true}).click();await p.getByRole('button',{name:'تأكيد الإلغاء',exact:true}).click();await check(p,p.getByText('ملغاة',{exact:true}));}
await run('F7a','Cancel active ticket',booked,async p=>{await login(p);await cancel(p);assert.equal(await p.evaluate(([d,t])=>window.__phase3Db.read('seats/'+d+'/'+t),[date,train]),0);return 'Cancelled status; both seats released';});
await run('F7b','Repeat cancellation prevented',booked,async p=>{await login(p);await cancel(p);assert.equal(await p.getByRole('button',{name:'إلغاء',exact:true}).count(),0);return 'Cancelled ticket has no cancellation button';});
await run('F8a','Reconnect with available capacity',{},async p=>{await login(p);await form(p);await choose(p);await p.evaluate(()=>window.__phase3Network(false));await dialog(p,()=>confirm(p),'Reservation saved locally');await p.evaluate(()=>window.__phase3Network(true));await check(p,p.getByText(/تمت مزامنة 1 حجز/));assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('rihal_pending_reservations')).length),0);return 'Pending booking synchronized';});
await run('F8b','Reconnect when capacity is full',{},async p=>{await login(p);await form(p);await choose(p);await p.evaluate(()=>window.__phase3Network(false));await dialog(p,()=>confirm(p),'Reservation saved locally');await p.evaluate(([d,t])=>window.__phase3Db.write('seats/'+d+'/'+t,100),[date,train]);await dialog(p,()=>p.evaluate(()=>window.__phase3Network(true)),'تعذّر تأكيد');assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('rihal_pending_reservations')).length),0);return 'Booking rejected on reconnection';});
await run('NF4a','Desktop booking controls',{},async p=>{await login(p);await form(p);await search(p);await check(p,p.getByRole('button',{name:'اختر ←',exact:true}).first());return 'Desktop flow accessible';});
await run('NF4b','Mobile booking controls',{},async p=>{await login(p);await form(p);await search(p);await check(p,p.getByRole('button',{name:'اختر ←',exact:true}).first());return 'Mobile flow accessible';},{width:390,height:844});
await browser.close();
await writeFile(out+'/results.json',JSON.stringify(results,null,2));
console.log('SUMMARY',JSON.stringify({tests:results.length,passed:results.filter(x=>x.status==='Pass').length,failed:results.filter(x=>x.status==='Fail').length}));
if(results.some(x=>x.status==='Fail'))process.exitCode=1;
