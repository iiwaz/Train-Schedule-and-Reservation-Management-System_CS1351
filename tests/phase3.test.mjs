import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { performance } from 'node:perf_hooks';

const root = new URL('../', import.meta.url);
async function loadModule(path, transform) {
  const original = await readFile(new URL(path, root), 'utf8');
  const js = stripTypeScriptTypes(transform(original), { mode: 'strip' });
  return import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));
}
const { encryptTicket, decryptTicket } = await loadModule('src/cryptoUtils.ts',
  s => s.replace('import.meta.env.VITE_ENC_SECRET', JSON.stringify('phase3-synthetic-test-secret')));
const uid = 'phase3-test-a';
const ticket = { passengerName: 'Test Passenger', passengerEmail: 'test@example.invalid', from: 'Riyadh',
  to: 'Jeddah', date: '2027-01-01', trainNumber: 'T1', passengers: 2, price: 200, createdAt: 42, status: 'confirmed' };
const writes = [];
let fail = false, sequence = 0, online = true;
const store = new Map();
const target = new EventTarget();
Object.defineProperty(globalThis, 'navigator', { configurable:true, value: { get onLine(){ return online; } } });
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k,v) => store.set(k,String(v)) };
globalThis.window = target;
globalThis.__phase3Firebase = {
  ref: (_,path) => path,
  push: path => path + '/' + ++sequence,
  set: async (path,data) => { if(fail) throw Error('simulated network error'); writes.push({path,data}); }
};
const { executeR2NetworkContingency: reserve, syncPendingReservations: sync, watchConnectionStatus: watch } =
  await loadModule('src/reservationContingency.ts',
    s => s.replace(/import\s*\{\s*ref,\s*push,\s*set\s*\}\s*from\s*['"]firebase\/database['"];?/, 'const {ref,push,set}=globalThis.__phase3Firebase;'));
const key = 'rihal_pending_reservations';
const pending = () => JSON.parse(localStorage.getItem(key) || '[]');
function reset(){ writes.length=0; store.clear(); fail=false; online=true; }
test('WB-P1 null record: unchanged',async()=>assert.equal(await decryptTicket(null,uid),null));
test('WB-P2 legacy record: unchanged',async()=>assert.deepEqual(await decryptTicket(ticket,uid),ticket));
test('WB-P3 valid encrypted record: exact recovery',async()=>assert.deepEqual(await decryptTicket(await encryptTicket(ticket,uid),uid),ticket));
test('WB-P4 malformed ciphertext: failure record',async()=>{
 const result=await decryptTicket({enc:'invalid',createdAt:42,status:'confirmed'},uid);
 assert.equal(result.passengerName,'(تعذّر فك التشفير)');assert.equal(result.passengerEmail,'');assert.equal(result.createdAt,42);assert.equal(result.status,'confirmed');
});
test('F-05 envelope has only metadata and ciphertext',async()=>{
 const encrypted=await encryptTicket(ticket,uid);assert.deepEqual(Object.keys(encrypted).sort(),['createdAt','enc','status','v']);assert.equal(encrypted.v,1);assert.ok(!encrypted.enc.includes(ticket.passengerEmail));
});
test('F-06 non-string enc: legacy compatibility',async()=>{const v={enc:123};assert.deepEqual(await decryptTicket(v,uid),v);});
test('F-07 Unicode ticket round trip',async()=>{const v={...ticket,passengerName:'محمد'};assert.deepEqual(await decryptTicket(await encryptTicket(v,uid),uid),v);});
test('F-R01 online reservation',async()=>{reset();assert.equal(await reserve(ticket,{},uid),'Reservation saved successfully!');assert.equal(writes.length,1);assert.ok(writes[0].path.startsWith('tickets/'+uid+'/'));assert.equal(pending().length,0);});
test('F-R02 offline reservation saved locally',async()=>{reset();online=false;assert.equal(await reserve(ticket,{},uid),'Connection lost. Reservation saved locally.');assert.equal(writes.length,0);assert.deepEqual(pending(),[{uid,data:ticket}]);});
test('F-R03 failed database write saved locally',async()=>{reset();fail=true;assert.equal(await reserve(ticket,{},uid),'Connection interrupted. Reservation saved locally.');assert.equal(pending().length,1);});
test('F-R04 reconnection synchronizes pending records',async()=>{reset();online=false;await reserve(ticket,{},uid);online=true;await sync({},uid);assert.equal(writes.length,1);assert.equal(pending().length,0);});
test('F-R05 failed synchronization retains record',async()=>{reset();online=false;await reserve(ticket,{},uid);online=true;fail=true;await sync({},uid);assert.equal(pending().length,1);assert.equal(writes.length,0);});
test('F-R06 other account record remains isolated',async()=>{reset();online=false;await reserve(ticket,{},'other-uid');await reserve(ticket,{},uid);online=true;await sync({},uid);assert.equal(writes.length,1);assert.equal(pending()[0].uid,'other-uid');assert.equal(pending().length,1);});
test('F-R07 connection notification and cleanup',()=>{reset();const events=[];const stop=watch(v=>events.push(v));target.dispatchEvent(new Event('offline'));target.dispatchEvent(new Event('online'));stop();target.dispatchEvent(new Event('offline'));assert.deepEqual(events,[true,false,true]);});
test('NF-S01 wrong UID cannot decrypt',async()=>{const v=await encryptTicket(ticket,uid);assert.equal((await decryptTicket(v,'other-uid')).passengerName,'(تعذّر فك التشفير)');});
test('NF-S02 tampered ciphertext rejected',async()=>{const v=await encryptTicket(ticket,uid);let [iv,cipher]=v.enc.split('.');cipher=(cipher[0]==='A'?'B':'A')+cipher.slice(1);assert.equal((await decryptTicket({...v,enc:iv+'.'+cipher},uid)).passengerName,'(تعذّر فك التشفير)');});
test('NF-S03 unique IV for identical plaintext',async()=>{const a=await encryptTicket(ticket,uid),b=await encryptTicket(ticket,uid);assert.notEqual(a.enc.split('.')[0],b.enc.split('.')[0]);});
test('NF-P01 100 concurrent round trips within proposed 5s threshold',async()=>{
 const start=performance.now();await Promise.all(Array.from({length:100},async()=>assert.deepEqual(await decryptTicket(await encryptTicket(ticket,uid),uid),ticket)));
 const elapsed=performance.now()-start;console.log('100 crypto round trips:',elapsed.toFixed(2),'ms');assert.ok(elapsed<5000);
});
