'use strict';
const $=id=>document.getElementById(id),token=document.querySelector('meta[name="jiwa-token"]').content;
let session=null,busy=false,generation=0,pending=null,approvalTimer=null,requestController=null;
let clip=null,clipURL=null,hold=null,voice;
let screenStream=null,screenRequest=false,screenVersion=0,still=null;
let configured=false,lastReply='',speechEpoch=0,speaking=false,consentResolver=null;
const phase=()=>voice?.phase||'idle';
function status(id,text,kind=''){$(id).textContent=text;$(id).className='status '+kind}
function activity(text){$('activity').textContent=text}
function message(role,text){
 const box=document.createElement('div');box.className='message '+role;
 const label=document.createElement('strong');label.textContent=role==='user'?'YOU':role==='error'?'NOTICE':'JIWA';
 const p=document.createElement('p');p.textContent=text;box.append(label,p);$('messages').append(box);$('messages').scrollTop=$('messages').scrollHeight
}
function stopSpeech(){
 ++speechEpoch;speaking=false;
 if('speechSynthesis'in window)speechSynthesis.cancel();
 $('speechStatus').textContent='Voice stopped.';update()
}
function speak(text,remember=true){
 if(remember)lastReply=text;
 if(!$('speak').checked||!session||document.hidden||phase()!=='idle'||!('speechSynthesis'in window)){
   $('speechStatus').textContent='Text reply ready.';update();return
 }
 const voices=speechSynthesis.getVoices().filter(v=>v.localService===true);
 const preferred=/[\u0900-\u097f]/.test(text)?['hi-IN','en-IN']:['en-IN','hi-IN'];
 const v=preferred.map(lang=>voices.find(v=>v.lang.toLowerCase()===lang.toLowerCase())).find(Boolean)||
   voices.find(v=>v.lang.toLowerCase().startsWith('en'))||voices[0];
 if(!v){$('speechStatus').textContent='No local speech voice ready. Text is available; try Replay.';update();return}
 ++speechEpoch;const epoch=speechEpoch;speechSynthesis.cancel();
 const u=new SpeechSynthesisUtterance(text);u.voice=v;u.lang=v.lang;speaking=true;
 $('speechStatus').textContent='Speaking · '+v.name;
 u.onend=()=>{if(epoch===speechEpoch){speaking=false;$('speechStatus').textContent='Reply finished.';update()}};
 u.onerror=()=>{if(epoch===speechEpoch){speaking=false;$('speechStatus').textContent='Local voice unavailable. Text reply retained.';update()}};
 try{speechSynthesis.speak(u)}catch(e){speaking=false;$('speechStatus').textContent='Local voice unavailable.'}
 update()
}
function update(){
 const live=!!session,working=busy||!!consentResolver,recording=phase()!=='idle';
 document.querySelectorAll('[data-live]').forEach(e=>e.disabled=!live||working||recording);
 $('start').disabled=live||working;$('stop').disabled=!live;
 // Do not disable a held button before its release event.
 $('holdTalk').disabled=!hold&&(!live||working||recording);
 $('holdTalk').classList.toggle('recording',phase()==='recording');
 $('holdLabel').textContent=phase()==='recording'?'Release to stop':phase()==='requesting'?'Waiting for permission…':'Hold to talk';
 $('micStart').disabled=!live||working||recording;
 $('micStop').disabled=!live||!['recording','requesting'].includes(phase());
 $('transcribe').disabled=!live||working||recording||!clip||!configured;
 $('discardAudio').disabled=!clip||working;
 $('screenStart').disabled=!live||working||recording||!!screenStream||screenRequest;
 $('screenStop').disabled=!screenStream&&!screenRequest;
 $('capture').disabled=!live||working||recording||!screenStream;
 $('clearImage').disabled=!still||working;
 $('approve').disabled=!live||working||recording||!pending;
 $('cancel').disabled=!live||working||!pending;
 $('replay').disabled=!live||working||recording||!lastReply;
 $('stopSpeech').disabled=!speaking;
 $('sessionDot').className='dot '+(live?'green':'');
 $('sessionStatus').textContent=live?'Session active':'Session stopped';
 $('proposeLabel').hidden=$('mode').value==='local';
 $('propose').disabled=!live||working||recording||$('mode').value==='local';
 $('attachment').textContent=still?($('mode').value==='local'?'Still retained · choose Smart or AI to share':'Screenshot will be included if sent to AI'):'No screenshot attached';
 $('send').textContent=$('mode').value==='local'?'Review local command':$('mode').value==='ai'?'Review AI message':'Review & send';
 $('clipStatus').textContent=clip?(!configured?'Clip ready. Configure your own API key to transcribe.':'Clip ready. Listen, then approve transcription or discard.'):'Recording stays local until you approve transcription.';
}
async function api(path,data={},opts={}){
 const res=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json','X-Jiwa-Token':token},body:JSON.stringify({session,...data}),...opts});
 const d=await res.json();if(!res.ok)throw Error(d.error||'Local request failed.');return d
}
function applyProvider(d){configured=d.configured;$('providerStatus').textContent=configured?'OpenAI configured · consent required':'No API key configured';$('model').value=d.model||$('model').value;$('transcribeModel').value=d.transcribe_model||$('transcribeModel').value}
function hideApproval(){pending=null;clearTimeout(approvalTimer);approvalTimer=null;$('approvalBox').hidden=true;update()}
function installApproval(d){
 if(!d.approval)return;
 pending=d.approval;$('approvalText').textContent=d.action;$('approvalBox').hidden=false;
 const value=pending;approvalTimer=setTimeout(()=>{if(pending===value){hideApproval();message('assistant','Approval expired. Request the action again.')}},60000);update()
}
function discardClip(){
 clip=null;if(clipURL)URL.revokeObjectURL(clipURL);clipURL=null;
 $('audioPreview').pause();$('audioPreview').removeAttribute('src');$('audioPreview').load();$('audioPreview').hidden=true;
 if(phase()==='idle')status('micStatus','Off');update()
}
function discardStill(){still=null;$('snapshot').removeAttribute('src');$('snapshot').hidden=true;update()}
function askConsent(title,detail){
 if(consentResolver||!session||document.hidden)return Promise.resolve(false);
 $('consentTitle').textContent=title;$('consentText').textContent=detail;
 return new Promise(resolve=>{consentResolver=resolve;update();$('consentDialog').showModal()})
}
function finishConsent(yes=false){
 const resolve=consentResolver;consentResolver=null;
 if($('consentDialog').open)$('consentDialog').close();
 if(resolve)resolve(yes);update()
}
$('consentSend').onclick=()=>finishConsent(true);
$('consentCancel').onclick=()=>finishConsent(false);
$('consentDialog').addEventListener('cancel',e=>{e.preventDefault();finishConsent(false)});
$('consentDialog').addEventListener('close',()=>{if(consentResolver&&!$('consentDialog').open)finishConsent(false)});
voice=new VoiceCapture({
 getMedia:navigator.mediaDevices?.getUserMedia?()=>navigator.mediaDevices.getUserMedia({audio:true,video:false}):null,
 Recorder:window.MediaRecorder,
 onState(p){
  status('micStatus',({idle:'Off',requesting:'Permission requested',recording:'Recording',finishing:'Finishing…'})[p],p==='recording'?'recording':'');
  if(p==='idle'&&hold){hold=null}
  update()
 },
 onClip(blob){
  if(!session||document.hidden)return;
  clip=blob;clipURL=URL.createObjectURL(blob);$('audioPreview').src=clipURL;$('audioPreview').hidden=false;
  status('micStatus','Clip ready','active');update()
 },
 onError(text){message('error',text);update()}
});
function startMic(){
 if(!session||busy||consentResolver||document.hidden||phase()!=='idle')return;
 discardClip();stopSpeech();return voice.begin()
}
function stopMic(keep=false){
 hold=null;
 if(keep){const requesting=phase()==='requesting';voice.finish();if(requesting)message('assistant','Microphone permission was still pending. Recording cancelled. Start again once permission is granted.')}
 else{voice.cancel();discardClip()}
 update()
}
function stopScreen(clear=true){
 screenVersion++;screenRequest=false;const s=screenStream;screenStream=null;
 if(s)s.getTracks().forEach(t=>t.stop());
 $('video').srcObject=null;$('video').hidden=true;status('screenStatus','Off');if(clear)discardStill();update()
}
function stopMedia(){stopMic(false);stopScreen(true);stopSpeech()}
async function run(fn){
 if(!session||busy||phase()!=='idle'||document.hidden)return;
 const g=generation;busy=true;const ctl=new AbortController();requestController=ctl;update();
 try{await fn(ctl.signal,g)}
 catch(e){if(g===generation&&e.name!=='AbortError')message('error',e.message)}
 finally{if(g===generation&&requestController===ctl){busy=false;requestController=null;activity(document.hidden?'Paused (tab hidden)':'Ready');update()}}
}
$('start').onclick=async()=>{
 if(session||busy)return;const startGeneration=generation;busy=true;update();
 try{
  let d;try{d=await api('/api/start')}catch(e){if(!e.message.includes('already active')||!confirm('An old browser session is active. End it and start a new session?'))throw e;d=await api('/api/start',{reset:true})}
  if(startGeneration!==generation||document.hidden){await api('/api/stop',{session:d.session}).catch(()=>{});return}
  session=d.session;generation++;applyProvider(d);activity('Ready');
  message('assistant','Session shuru! Hold to talk, or type a message. Local time and commands need no API key.')
 }catch(e){message('error',e.message)}finally{busy=false;update()}
};
$('stop').onclick=async()=>{
 if(!session)return;const old=session;generation++;
 if(requestController)requestController.abort();requestController=null;finishConsent(false);stopMedia();hideApproval();
 session=null;busy=true;configured=false;lastReply='';$('key').value='';$('command').value='';$('propose').checked=false;
 $('windows').replaceChildren(new Option('Select a window',''));$('messages').replaceChildren();$('providerStatus').textContent='Session stopped';activity('Stopping session…');update();
 try{await api('/api/stop',{session:old});activity('Session stopped');message('assistant','Session stopped. Mic, screen, local drafts, and pending approvals cleared. A previously sent provider request may still finish.')}
 catch(e){activity('Local session stopped; server acknowledgement failed.');message('error','Close the server console to reset it before restarting.')}
 finally{busy=false;update()}
};
window.addEventListener('pagehide',()=>{
 const old=session;generation++;requestController?.abort();finishConsent(false);stopMedia();hideApproval();
 session=null;busy=false;configured=false;lastReply='';$('key').value='';$('command').value='';$('messages').replaceChildren();$('propose').checked=false;$('providerStatus').textContent='Session stopped';$('windows').replaceChildren(new Option('Select a window',''));activity('Session stopped');update();
 if(old)fetch('/api/stop',{method:'POST',headers:{'Content-Type':'application/json','X-Jiwa-Token':token},body:JSON.stringify({session:old}),keepalive:true}).catch(()=>{})
});
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){
  finishConsent(false);stopMedia();if(requestController){requestController.abort();activity('Tab hidden; local request cancelled. A sent provider request may still finish.')}
  hideApproval();if(session)api('/api/cancel').catch(()=>{})
 }else if(session&&!busy)activity('Ready')
});
$('save').onclick=()=>run(async(signal,g)=>{
 const d=await api('/api/config',{key:$('key').value,model:$('model').value.trim(),transcribe_model:$('transcribeModel').value.trim()},{signal});
 if(g!==generation||signal.aborted)return;$('key').value='';applyProvider(d);hideApproval();message('assistant','Provider settings applied. No data was sent.')
});
$('forget').onclick=()=>run(async(signal,g)=>{
 const d=await api('/api/config',{clear_key:true,model:$('model').value,transcribe_model:$('transcribeModel').value},{signal});
 if(g!==generation||signal.aborted)return;$('key').value='';applyProvider(d);hideApproval();message('assistant','Session API key cleared.')
});
$('mode').onchange=update;
$('speak').onchange=()=>{if(!$('speak').checked)stopSpeech();update()};
$('replay').onclick=()=>{if(lastReply){$('speak').checked=true;speak(lastReply,false)}};
$('stopSpeech').onclick=stopSpeech;
$('micStart').onclick=startMic;
$('micStop').onclick=()=>stopMic(true);
$('discardAudio').onclick=discardClip;
function holdStart(kind,id){
 if(hold||!session||busy||consentResolver||document.hidden||phase()!=='idle')return;
 hold={kind,id};startMic();update()
}
function holdEnd(kind,id,keep=true){
 if(!hold||hold.kind!==kind||hold.id!==id)return;
 stopMic(keep)
}
const talk=$('holdTalk');
talk.addEventListener('pointerdown',e=>{
 if(e.button!==0||talk.disabled)return;e.preventDefault();
 // Capture release even when the pointer moves outside the button.
 try{talk.setPointerCapture(e.pointerId)}catch(_){}
 holdStart('pointer',e.pointerId)
});
talk.addEventListener('pointerup',e=>{e.preventDefault();holdEnd('pointer',e.pointerId)});
talk.addEventListener('pointercancel',e=>holdEnd('pointer',e.pointerId,false));
talk.addEventListener('lostpointercapture',e=>holdEnd('pointer',e.pointerId,false));
talk.addEventListener('keydown',e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();if(!e.repeat)holdStart('keyboard',e.key)}});
talk.addEventListener('keyup',e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();holdEnd('keyboard',e.key)}});
talk.addEventListener('blur',()=>{if(hold?.kind==='keyboard')stopMic(false)});
window.addEventListener('blur',()=>{if(hold)stopMic(false)});
function dataURL(blob){return new Promise((resolve,reject)=>{const f=new FileReader();f.onload=()=>resolve(f.result);f.onerror=()=>reject(Error('Could not read recording.'));f.readAsDataURL(blob)})}
$('transcribe').onclick=()=>{
 if(!clip||!configured)return;const selected=clip;
 run(async(signal,g)=>{
  if(!(await askConsent('Transcribe this recording?','Only the reviewed microphone clip will be uploaded to OpenAI. No screenshot, chat history or desktop action is included.')))return;
  if(g!==generation||signal.aborted||document.hidden)return;
  hideApproval();activity('Sending approved audio to OpenAI…');const audio=await dataURL(selected);
  if(g!==generation||signal.aborted||document.hidden)return;
  const d=await api('/api/transcribe',{audio,mime:selected.type,consent:true},{signal});
  if(g!==generation||signal.aborted||document.hidden)return;
  $('command').value=d.transcript;discardClip();$('command').focus();
  message('assistant','Transcript ready. Check or edit it below, then choose Review & send. Nothing has been executed.')
 })
};
$('screenStart').onclick=async()=>{
 if(!session||screenRequest||screenStream||busy||document.hidden)return;
 const g=generation,v=++screenVersion;screenRequest=true;status('screenStatus','Choose a surface');update();
 try{
  if(!navigator.mediaDevices?.getDisplayMedia)throw Error('Screen sharing unavailable. Use Chrome or Edge on localhost.');
  const s=await navigator.mediaDevices.getDisplayMedia({video:true,audio:false});
  if(g!==generation||v!==screenVersion||document.hidden){s.getTracks().forEach(t=>t.stop());return}
  screenStream=s;$('video').srcObject=s;$('video').hidden=false;
  s.getVideoTracks()[0].addEventListener('ended',()=>{if(screenStream===s)stopScreen(true)});
  status('screenStatus','Sharing locally','active')
 }catch(e){if(v===screenVersion){stopScreen(true);message('error',e.message)}}
 finally{if(v===screenVersion){screenRequest=false;update()}}
};
$('screenStop').onclick=()=>stopScreen(false);$('clearImage').onclick=discardStill;
$('capture').onclick=()=>{
 const vid=$('video');if(!screenStream||!vid.videoWidth){message('error','Wait for the preview to load.');return}
 const c=document.createElement('canvas'),ratio=Math.min(1,1600/Math.max(vid.videoWidth,vid.videoHeight));
 c.width=Math.round(vid.videoWidth*ratio);c.height=Math.round(vid.videoHeight*ratio);c.getContext('2d').drawImage(vid,0,0,c.width,c.height);
 still=c.toDataURL('image/jpeg',.82);$('snapshot').src=still;$('snapshot').hidden=false;update()
};
$('refresh').onclick=()=>run(async(signal,g)=>{
 const d=await api('/api/windows',{}, {signal});if(g!==generation||signal.aborted)return;hideApproval();
 $('windows').replaceChildren(new Option('Select a window',''),...d.windows.map(w=>new Option(w.title,w.id)));
 message('assistant',d.windows.length+' visible windows listed locally. Select the intended target.')
});
function submit(text,requestedMode){
 if(!session||busy||!text.trim()||phase()!=='idle')return;
 const target=$('windows').value,chosenImage=requestedMode==='local'?null:still,allowProposal=$('propose').checked;
 run(async(signal,g)=>{
  let mode=requestedMode;
  if(mode==='smart'){
   activity('Checking local command…');
   mode=chosenImage?'ai':(await api('/api/route',{text,window:target},{signal})).mode;
  }
  if(g!==generation||signal.aborted||document.hidden)return;
  const image=mode==='ai'?chosenImage:null,propose=mode==='ai'&&allowProposal;
  if(mode==='ai'){
   if(!configured){message('error','Configure an OpenAI API key for AI, or select Local commands. Your text is retained.');return}
   const detail='Send this edited message and up to four recent AI exchanges to OpenAI'+(image?', including the selected screenshot. Review it for private information.':'. No screenshot is included.')+
    (propose?' AI may suggest one local action, but cannot execute it without a separate approval.':' No desktop action suggestion is enabled.');
   if(!(await askConsent('Send this message to AI?',detail)))return;
  }
  if(g!==generation||signal.aborted||document.hidden)return;
  hideApproval();$('propose').checked=false;
  activity(mode==='ai'?'Sending approved AI request…':'Checking local command…');
  const d=await api('/api/ask',{text,mode,window:target,consent:mode==='ai',screen_consent:!!image,image,propose_action:propose},{signal});
  if(g!==generation||signal.aborted||document.hidden)return;
  message('user',text);if($('command').value===text)$('command').value='';
  message('assistant',d.reply);if(image)discardStill();installApproval(d);speak(d.reply)
 })
}
$('form').onsubmit=e=>{e.preventDefault();submit($('command').value,$('mode').value)};
document.querySelectorAll('[data-command]').forEach(b=>b.onclick=()=>submit(b.dataset.command,'local'));
$('approve').onclick=()=>{
 const approval=pending;if(!approval)return;hideApproval();
 run(async(signal,g)=>{const d=await api('/api/approve',{approval},{signal});if(g!==generation||signal.aborted)return;message('assistant',d.reply);speak(d.reply)})
};
$('cancel').onclick=()=>{
 hideApproval();run(async(signal,g)=>{const d=await api('/api/cancel',{}, {signal});if(g===generation&&!signal.aborted)message('assistant',d.reply)})
};
update();
