import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
const html=fs.readFileSync(new URL('../classic.html',import.meta.url),'utf8');
const catalog=JSON.parse(html.match(/const MEDIA_CATALOG=Object.freeze\(([^\n]+)\);/)[1]);
const src=html.slice(html.indexOf('/* Private R2 lesson media.'),html.indexOf('\nconst slides='));
const signed=key=>'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com/levelup-media/'+key+'?X-Amz-Signature=test';
function harness(){
 let token='test-session-a',count=0,reply=null;
 const calls=[];
 const ctx=vm.createContext({Map,URL,AbortController,setTimeout,clearTimeout,Date,console,
  localStorage:{getItem:()=>token?JSON.stringify({access_token:token}):null},
  fetch:async(url,opts)=>{
   count++;calls.push({url,opts});
   const id=JSON.parse(opts.body).lessonId,item=catalog[id];
   const payload={lessonId:id,expiresIn:900,expiresAt:new Date(Date.now()+900000).toISOString(),videoUrl:signed(item.video),captionsUrl:signed(item.captions),imageUrl:item.image?signed(item.image):null,contextImages:Object.fromEntries(Object.entries(item.contextImages).map(([k,v])=>[k,signed(v)]))};
   return reply?reply(payload):{ok:true,status:200,json:async()=>payload};
  },
  MEDIA_CATALOG:catalog
 });
 vm.runInContext(src,ctx);
 return {ctx,calls,request:(id,force=false)=>vm.runInContext('mediaRequest('+JSON.stringify(id)+','+force+')',ctx),setToken:t=>token=t,setReply:f=>reply=f,get count(){return count;}};
}
test('All 17 lessons return exact key-scoped signed links and all 16 illustrations',async()=>{
 const h=harness(),images=new Set();
 for(const [id,item] of Object.entries(catalog)){
  const r=await h.request(id);
  assert.equal(r.videoUrl,signed(item.video));assert.equal(r.captionsUrl,signed(item.captions));assert.equal(r.imageUrl,item.image?signed(item.image):null);
  if(r.imageUrl)images.add(r.imageUrl);
  for(const [name,key] of Object.entries(item.contextImages)){assert.equal(r.context[name],signed(key));images.add(r.context[name]);}
 }
 assert.equal(h.count,17);assert.equal(images.size,16);
 assert.ok(h.calls.every(c=>c.url==='https://dnijrzotfyvmmnmueknk.supabase.co/functions/v1/levelup-media-links'&&c.opts.credentials==='omit'&&c.opts.cache==='no-store'));
});
test('Without sign-in, the media endpoint is not called',async()=>{const h=harness();h.setToken(null);await assert.rejects(h.request('RD_01'),e=>e.code==='sign_in');assert.equal(h.count,0);});
test('Concurrent media load deduplicates, cached requests reuse until refresh',async()=>{const h=harness();await Promise.all([h.request('RD_01'),h.request('RD_01')]);await h.request('RD_01');assert.equal(h.count,1);await h.request('RD_01',true);assert.equal(h.count,2);});
test('A changed session does not reuse cached links',async()=>{const h=harness();await h.request('RD_01');h.setToken('test-session-b');await h.request('RD_01');assert.equal(h.count,2);h.setToken(null);await assert.rejects(h.request('RD_01'),e=>e.code==='sign_in');});
test('Unauthenticated response and service error are distinguishable',async()=>{const h=harness();h.setReply(()=>({ok:false,status:401}));await assert.rejects(h.request('RD_01'),e=>e.code==='sign_in');h.setReply(()=>({ok:false,status:502}));await assert.rejects(h.request('RD_01'),e=>e.code==='media_unavailable');});
test('An unsafe host, wrong path, or invalid expiry fails closed',async()=>{const h=harness();for(const mutate of [d=>d.videoUrl='https://example.com/a?X-Amz-Signature=x',d=>d.videoUrl=signed(catalog.RD_02.video),d=>d.expiresAt='2000-01-01T00:00:00Z']){h.setReply(d=>{mutate(d);return{ok:true,status:200,json:async()=>d};});await assert.rejects(h.request('RD_01',true),e=>e.code==='invalid_media');}});
test('An out-of-catalog lesson never requests an arbitrary object',async()=>{const h=harness();await assert.rejects(h.request('../private'),e=>e.code==='invalid_media');assert.equal(h.count,0);});
test('After expiry, request fetches new links rather than returning stale ones',async()=>{const h=harness();await h.request('RD_01');vm.runInContext("MEDIA_CACHE.get('RD_01').expiresAt=Date.now()-1",h.ctx);await h.request('RD_01');assert.equal(h.count,2);});
test('HTML compiles, contains a separate preview key and 17 lessons',()=>{
 new Function(html.match(/<script>([\s\S]*)<\/script>/)[1]);
 assert.deepEqual(Object.keys(catalog),Array.from({length:17},(_,i)=>'RD_'+String(i+1).padStart(2,'0')));
 assert.ok(html.includes("const KEY='lu-resume-classic-r2-isolated-preview-v1'"));
 assert.ok(!html.includes('attachVideo('));
 assert.ok(html.includes('1,275 AVAILABLE'));
});
