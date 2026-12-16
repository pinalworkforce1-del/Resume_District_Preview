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

function curriculumHarness(prior=null){
 const storage={getItem:key=>key==='lu-resume-classic-r2-isolated-preview-v1'&&prior?JSON.stringify(prior):null,setItem:()=>{}};
 const ctx=vm.createContext({Map,URL,AbortController,setTimeout,clearTimeout,Date,console,localStorage:storage});
 let script=html.match(/<script>([\s\S]*)<\/script>/)[1];
 script=script.slice(0,script.indexOf("window.addEventListener('focus'")).replace(/render\(\);\s*$/,'');
 vm.runInContext(script,ctx);
 return src=>vm.runInContext(src,ctx);
}
test('Default video on; a saved choice to turn video off persists',()=>{
 const run=curriculumHarness();assert.equal(run('st.video'),true);
 const previous=JSON.parse(run('JSON.stringify(st)'));previous.video=false;
 assert.equal(curriculumHarness(previous)('st.video'),false);
 delete previous.videoDefaultV2;
 assert.equal(curriculumHarness(previous)('st.video'),true);
 assert.ok(html.includes('hydrateLessonMedia(force=false,position=0,shouldPlay=true)'));
 assert.ok(html.includes('Press Play to hear Nova'));
});
test('All skill scenarios must be completed; sidebar cannot skip required work',()=>{
 const run=curriculumHarness();
 assert.equal(run('firstRequiredIncomplete()'),4);
 assert.equal(run('canNavigate(4)'),true);
 assert.equal(run('canNavigate(5)'),false);
 run("st.completed=skillScenarios.slice(0,4).map(x=>'skill-'+x[0])");
 assert.equal(run('lessonGate(4).remaining.length'),1);
 assert.equal(run('canNavigate(5)'),false);
 run("st.completed.push('skill-'+skillScenarios[4][0])");
 assert.equal(run('lessonGate(4).complete'),true);
 assert.equal(run('canNavigate(5)'),true);
 assert.equal(run('canNavigate(6)'),false);
});
test('Experience gating accepts honest no and requires saved evidence for yes',()=>{
 const run=curriculumHarness();
 run("st.completed=sources.map(x=>'source-'+slug(x[0]));for(const x of sources)A().experienceFit[x[0]]='not-me'");
 assert.equal(run('lessonGate(5).complete'),true);
 run("A().experienceFit.Sports='use';A().experienceResponses.Sports={skills:['Teamwork'],note:'Helped team practice.'}");
 assert.equal(run('lessonGate(5).complete'),false);
 run("st.savedSources.Sports=true");
 assert.equal(run('lessonGate(5).complete'),true);
 run("A().experienceResponses.Sports.note=''");
 assert.equal(run('lessonGate(5).complete'),false);
});
test('Email checkpoint requires finish; anatomy requires all sections and save',()=>{
 const run=curriculumHarness();
 run("st.emailPicks=Object.fromEntries(emails.map((x,i)=>[i,0]))");
 assert.equal(run('lessonGate(7).complete'),false);
 run("st.completed.push('email')");
 assert.equal(run('lessonGate(7).complete'),true);
 run("st.anatomySeen=[0,1,2,3,4]");
 assert.equal(run('lessonGate(8).complete'),false);
 run("st.completed.push('anatomy')");
 assert.equal(run('lessonGate(8).complete'),true);
});
test('Quality requires all three comparisons and answers to all eight questions',()=>{
 const run=curriculumHarness();
 run("st.completed=qs.map(q=>q[0]);st.comparisonSeen=[0,1,2]");
 assert.equal(run('lessonGate(9).complete'),false);
 assert.equal(run('lessonGate(9).questions.length'),8);
 run("st.quizPicks=Object.fromEntries(qs.map(q=>[q[0],q[4]]))");
 assert.equal(run('lessonGate(9).complete'),true);
 run("st.comparisonSeen=[0,1]");
 assert.equal(run('lessonGate(9).complete'),false);
});
test('Bonus and feedback remain optional, required single activities must be saved',()=>{
 const run=curriculumHarness();
 assert.equal(run('lessonGate(10).complete'),true);
 assert.equal(run('lessonGate(16).complete'),true);
 assert.equal(run('lessonGate(6).complete'),false);
 run("st.completed.push('translator')");
 assert.equal(run('lessonGate(6).complete'),true);
});
test('Keep exploring selects an unfinished item, then reaches a later remaining item',()=>{
 const run=curriculumHarness();
 assert.equal(run('nextRemaining([0,1,3],1)'),1);
 assert.equal(run('nextRemaining([0,1,3],2)'),3);
 assert.equal(run('nextRemaining([0,1],4)'),0);
});
