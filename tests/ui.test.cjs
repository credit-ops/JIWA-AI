'use strict';
// VM-based integration of the actual browser app and voice controller with fake DOM,
// media streams, speech voices and local HTTP responses. No real hardware or provider.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const web=path.join(__dirname,'../web');
const html=fs.readFileSync(path.join(web,'index.html'),'utf8');
const defer=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
const flush=async()=>{for(let i=0;i<5;i++)await new Promise(r=>setImmediate(r))};
class Events{
 constructor(){this.listeners={}}
 addEventListener(name,fn){(this.listeners[name]??=[]).push(fn)}
 fire(name,extra={}){const e={preventDefault(){},...extra};for(const fn of this.listeners[name]||[])fn(e);return e}
}
class Element extends Events{
 constructor(id=''){super();this.id=id;this.value='';this.textContent='';this.children=[];this.hidden=false;this.disabled=false;this.open=false;this.className='';this.checked=false;this.classList={toggle(){}}}
 append(...items){this.children.push(...items)}
 replaceChildren(...items){this.children=items}
 removeAttribute(name){delete this[name]}
 pause(){} load(){} focus(){} setPointerCapture(){}
 showModal(){if(this.open)throw Error('Already open');this.open=true}
 close(){this.open=false;queueMicrotask(()=>this.fire('close'))}
}
function makeStream(){const track=new Events();track.stops=0;track.stop=()=>{track.stops++};return {track,getTracks:()=>[track]}}
function harness(){
 const els={},ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(x=>x[1]);for(const id of ids)els[id]=new Element(id);
 els.mode.value='smart';els.speak.checked=true;els.model.value='mock';els.transcribeModel.value='mock';els.approvalBox.hidden=true;els.audioPreview.hidden=true;
 const live=[...html.matchAll(/<[^>]*\bid="([^"]+)"[^>]*\bdata-live\b[^>]*>/g)].map(x=>els[x[1]]);
 const doc=new Events();doc.hidden=false;doc.getElementById=id=>{if(!els[id])throw Error('Missing element '+id);return els[id]};
 doc.querySelector=()=>({content:'mock-token'});doc.querySelectorAll=q=>q==='[data-live]'?live:[];doc.createElement=()=>new Element();
 const window=new Events(),requests=[],mediaRequests=[],recorders=[],spoken=[],timers=new Map();let serial=0,sessionNum=0;
 class MediaRecorder{
  static isTypeSupported(t){return t.startsWith('audio/webm')}
  constructor(s,{mimeType}){this.stream=s;this.mimeType=mimeType;this.state='inactive';recorders.push(this)}
  start(){this.state='recording'}
  stop(){this.state='inactive';const ondata=this.ondataavailable,onstop=this.onstop;queueMicrotask(()=>{ondata?.({data:new Blob(['mock audio'])});onstop?.()})}
 }
 class FileReader{readAsDataURL(blob){blob.arrayBuffer().then(b=>{this.result='data:'+blob.type+';base64,'+Buffer.from(b).toString('base64');this.onload?.()})}}
 class SpeechSynthesisUtterance{constructor(text){this.text=text}}
 const synth={getVoices:()=>[{name:'Remote voice',lang:'en-IN',localService:false},{name:'Local India',lang:'en-IN',localService:true}],cancel(){},speak(u){spoken.push(u)}};
 const getUserMedia=()=>{const d=defer();mediaRequests.push(d);return d.promise};
 const fetch=async(url,opt)=>{
  const body=JSON.parse(opt.body);requests.push({url,body});
  let data={};
  switch(url){
   case '/api/start':data={session:'session-'+(++sessionNum),configured:true,model:'mock',transcribe_model:'mock'};break;
   case '/api/stop':data={reply:'stopped'};break;
   case '/api/transcribe':data={transcript:'Chrome kholo'};break;
   case '/api/route':data={mode:/chrome|time|google/i.test(body.text)?'local':'ai'};break;
   case '/api/ask':
    if(body.mode==='local'&&/chrome/i.test(body.text))data={reply:'Review action',approval:'approval-1',action:'Open: chrome',expires_seconds:60};
    else if(body.mode==='local'&&/google par/i.test(body.text))data={reply:'Review search',approval:'approval-2',action:'Open Google and send search query: Delhi weather',expires_seconds:60};
    else data={reply:body.mode==='local'?'The time is 10:15 AM (local time).':'Bilkul, yeh AI reply hai.'};
    break;
   case '/api/approve':data={reply:'Approved mock launch'};break;
   case '/api/cancel':data={reply:'Cancelled'};break;
   default:throw Error('Unexpected request '+url)
  }
  return {ok:true,json:async()=>data}
 };
 Object.assign(window,{MediaRecorder,speechSynthesis:synth});
 const context=vm.createContext({window,document:doc,navigator:{mediaDevices:{getUserMedia}},fetch,Blob,FileReader,SpeechSynthesisUtterance,speechSynthesis:synth,
  Option:class{constructor(label,value){this.label=label;this.value=value}},AbortController,URL:{createObjectURL:()=> 'blob:mock',revokeObjectURL(){}},
  setTimeout:f=>{timers.set(++serial,f);return serial},clearTimeout:id=>timers.delete(id),confirm:()=>true,console});
 vm.runInContext(fs.readFileSync(path.join(web,'voice.js'),'utf8'),context,{filename:'voice.js'});
 vm.runInContext(fs.readFileSync(path.join(web,'app.js'),'utf8'),context,{filename:'app.js'});
 const count=url=>requests.filter(r=>r.url===url).length;
 return {els,doc,window,requests,mediaRequests,recorders,spoken,count,phase:()=>vm.runInContext('voice.phase',context),
  start:()=>els.start.onclick(),stop:()=>els.stop.onclick(),submit:()=>els.form.onsubmit({preventDefault(){}})}
}
test('actual UI: hung first microphone permission; Stop, restart, late stream does not record',async()=>{
 const h=harness();await h.start();h.els.micStart.onclick();assert.equal(h.phase(),'requesting');
 await h.stop();assert.equal(h.phase(),'idle');await h.start();
 h.els.micStart.onclick();assert.equal(h.phase(),'requesting');
 const fresh=makeStream(),stale=makeStream();h.mediaRequests[1].resolve(fresh);await flush();assert.equal(h.phase(),'recording');
 h.mediaRequests[0].resolve(stale);await flush();assert.equal(stale.track.stops,1);assert.equal(fresh.track.stops,0);assert.equal(h.recorders.length,1);assert.equal(h.els.micStatus.textContent,'Recording');
 await h.stop();assert.equal(fresh.track.stops,1);assert.equal(h.count('/api/transcribe'),0)
});
test('actual UI: hide while permission pending; visibility restore and late stream are safe',async()=>{
 const h=harness();await h.start();h.els.micStart.onclick();h.doc.hidden=true;h.doc.fire('visibilitychange');
 assert.equal(h.phase(),'idle');h.doc.hidden=false;h.doc.fire('visibilitychange');
 const stale=makeStream();h.mediaRequests[0].resolve(stale);await flush();
 assert.equal(stale.track.stops,1);assert.equal(h.recorders.length,0);assert.equal(h.els.micStatus.textContent,'Off');assert.equal(h.count('/api/cancel'),1);await h.stop()
});
test('actual UI: hold and release before pending permission resolves',async()=>{
 const h=harness();await h.start();
 h.els.holdTalk.fire('pointerdown',{button:0,pointerId:1});assert.equal(h.phase(),'requesting');
 h.els.holdTalk.fire('pointerup',{pointerId:1});assert.equal(h.phase(),'idle');
 const stale=makeStream();h.mediaRequests[0].resolve(stale);await flush();assert.equal(stale.track.stops,1);assert.equal(h.recorders.length,0);await h.stop()
});
test('actual UI: record, review, deny transcription, explicitly consent, edit transcript, approve Chrome separately',async()=>{
 const h=harness();await h.start();h.els.micStart.onclick();h.mediaRequests[0].resolve(makeStream());await flush();
 h.els.micStop.onclick();await flush();assert.equal(h.els.micStatus.textContent,'Clip ready');assert.equal(h.count('/api/transcribe'),0);
 h.els.transcribe.onclick();await flush();assert.equal(h.els.consentDialog.open,true);h.els.consentCancel.onclick();await flush();assert.equal(h.count('/api/transcribe'),0);assert.equal(h.els.micStatus.textContent,'Clip ready');
 h.els.transcribe.onclick();await flush();h.els.consentSend.onclick();await flush();assert.equal(h.count('/api/transcribe'),1);
 assert.equal(h.els.command.value,'Chrome kholo');assert.equal(h.count('/api/ask'),0);assert.equal(h.count('/api/approve'),0);
 h.els.command.value='Google Chrome open karo';h.submit();await flush();
 assert.equal(h.count('/api/route'),1);const ask=h.requests.find(r=>r.url==='/api/ask').body;
 assert.equal(ask.text,'Google Chrome open karo');assert.equal(ask.mode,'local');assert.equal(ask.consent,false);
 assert.equal(h.els.approvalBox.hidden,false);assert.equal(h.count('/api/approve'),0);
 h.els.approve.onclick();await flush();assert.equal(h.count('/api/approve'),1);assert.equal(h.els.approvalBox.hidden,true);
 await h.stop()
});
test('actual UI: smart English time uses no AI consent, response spoken locally not remote',async()=>{
 const h=harness();await h.start();h.els.command.value='What’s the time?';h.submit();await flush();
 assert.equal(h.els.consentDialog.open,false);const ask=h.requests.find(r=>r.url==='/api/ask').body;
 assert.equal(ask.mode,'local');assert.equal(ask.consent,false);assert.equal(h.spoken.at(-1).voice.localService,true);
 assert.match(h.spoken.at(-1).text,/The time/);await h.stop()
});
test('actual UI: AI consent separate from transcription; cancel retains text; approve sends once',async()=>{
 const h=harness();await h.start();h.els.command.value='Mujhe accounting samjhao';h.submit();await flush();
 assert.equal(h.els.consentDialog.open,true);assert.equal(h.count('/api/ask'),0);
 h.els.consentCancel.onclick();await flush();assert.equal(h.els.command.value,'Mujhe accounting samjhao');
 h.submit();await flush();h.els.consentSend.onclick();await flush();
 assert.equal(h.count('/api/ask'),1);assert.equal(h.requests.find(r=>r.url==='/api/ask').body.consent,true);
 assert.equal(h.els.command.value,'');assert.equal(h.count('/api/approve'),0);await h.stop()
});
test('actual UI: tab hidden during consent cancels transfer and clears media',async()=>{
 const h=harness();await h.start();h.els.command.value='Explain GST';h.submit();await flush();assert.equal(h.els.consentDialog.open,true);
 h.doc.hidden=true;h.doc.fire('visibilitychange');await flush();assert.equal(h.els.consentDialog.open,false);
 assert.equal(h.count('/api/ask'),0);h.doc.hidden=false;h.doc.fire('visibilitychange');await h.stop()
});

test('actual UI: successful hold-to-talk release creates clip, no upload',async()=>{
 const h=harness();await h.start();h.els.holdTalk.fire('pointerdown',{button:0,pointerId:3});
 const s=makeStream();h.mediaRequests[0].resolve(s);await flush();assert.equal(h.phase(),'recording');
 h.els.holdTalk.fire('pointerup',{pointerId:3});await flush();assert.equal(s.track.stops,1);
 assert.equal(h.els.micStatus.textContent,'Clip ready');assert.equal(h.count('/api/transcribe'),0);await h.stop()
});
test('actual UI: Hinglish Google search shows exact preview and cancellation does not execute',async()=>{
 const h=harness();await h.start();h.els.command.value='Google par Delhi weather search karo';h.submit();await flush();
 assert.match(h.els.approvalText.textContent,/Delhi weather/);assert.equal(h.count('/api/approve'),0);
 h.els.cancel.onclick();await flush();assert.equal(h.count('/api/cancel'),1);assert.equal(h.count('/api/approve'),0);await h.stop()
});
