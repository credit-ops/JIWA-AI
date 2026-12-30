'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const VoiceCapture=require('../web/voice.js');
const defer=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
class Track{
 constructor(){this.stops=0;this.events={}}
 stop(){this.stops++}
 addEventListener(name,fn){this.events[name]=fn}
}
function stream(){const track=new Track();return {track,getTracks(){return [track]}}}
class Recorder{
 static isTypeSupported(t){return t.startsWith('audio/webm')}
 constructor(s,opts){this.stream=s;this.mimeType=opts.mimeType;this.state='inactive'}
 start(){this.state='recording'}
 stop(){this.state='inactive'}
 emitData(s='voice'){this.ondataavailable?.({data:new Blob([s])})}
 emitStop(){this.onstop?.()}
}
function harness(){
 const requests=[],states=[],clips=[],errors=[],timers=[];
 const capture=new VoiceCapture({getMedia:()=>{let d=defer();requests.push(d);return d.promise},Recorder,
  onState:p=>states.push(p),onClip:c=>clips.push(c),onError:e=>errors.push(e),maxBytes:20,
  setTimer:f=>{timers.push(f);return timers.length},clearTimer:()=>{}});
 return {capture,requests,states,clips,errors,timers}
}
test('recording finishes; clip only after explicit release and final data event',async()=>{
 const h=harness(),s=stream();const p=h.capture.begin();h.requests[0].resolve(s);assert.equal(await p,true);
 const r=h.capture.recorder;r.emitData();assert.equal(h.clips.length,0);assert.equal(h.capture.phase,'recording');
 assert.equal(h.capture.finish(),true);assert.equal(s.track.stops,1);r.emitStop();
 assert.equal(h.clips.length,1);assert.equal(h.clips[0].type,'audio/webm');assert.equal(await h.clips[0].text(),'voice');assert.equal(h.capture.phase,'idle')
});
test('release while permission pending: late stream is stopped, no recording or clip',async()=>{
 const h=harness(),p=h.capture.begin();assert.equal(h.capture.phase,'requesting');h.capture.finish();
 const s=stream();h.requests[0].resolve(s);assert.equal(await p,false);assert.equal(s.track.stops,1);assert.equal(h.capture.phase,'idle');assert.equal(h.clips.length,0)
});
test('stop-session then restart: stale first permission resolving during second request cannot clear it',async()=>{
 const h=harness(),p1=h.capture.begin();h.capture.cancel();const p2=h.capture.begin();
 const old=stream(),fresh=stream();h.requests[0].resolve(old);await p1;
 assert.equal(old.track.stops,1);assert.equal(h.capture.phase,'requesting');assert.equal(h.capture.recorder,null);
 h.requests[1].resolve(fresh);await p2;assert.equal(h.capture.phase,'recording');assert.equal(h.capture.recorder.stream,fresh);assert.equal(fresh.track.stops,0);h.capture.cancel()
});
test('hide/restart and late first stream after new recorder starts: fresh stream remains intact',async()=>{
 const h=harness(),oldP=h.capture.begin();h.capture.cancel();const freshP=h.capture.begin(),fresh=stream(),stale=stream();
 h.requests[1].resolve(fresh);await freshP;const current=h.capture.recorder;
 h.requests[0].resolve(stale);await oldP;assert.equal(stale.track.stops,1);assert.equal(fresh.track.stops,0);
 assert.equal(h.capture.recorder,current);assert.equal(h.capture.phase,'recording');h.capture.cancel()
});
test('late rejection from prior permission does not affect the restarted session',async()=>{
 const h=harness(),p1=h.capture.begin();h.capture.cancel();const p2=h.capture.begin();
 h.requests[0].reject(new Error('old permission denied'));await p1;
 assert.equal(h.errors.length,0);assert.equal(h.capture.phase,'requesting');
 h.requests[1].resolve(stream());await p2;assert.equal(h.capture.phase,'recording');h.capture.cancel()
});
test('hide while actively recording discards audio, stops tracks and old queued events',async()=>{
 const h=harness(),s=stream(),p=h.capture.begin();h.requests[0].resolve(s);await p;
 const r=h.capture.recorder,oldStop=r.onstop,oldData=r.ondataavailable;r.emitData();h.capture.cancel();
 oldData({data:new Blob(['late'])});oldStop();assert.equal(s.track.stops,1);assert.equal(h.clips.length,0);assert.equal(h.capture.phase,'idle')
});
test('hide while finalizing prevents a delayed onstop from creating a clip',async()=>{
 const h=harness(),p=h.capture.begin(),s=stream();h.requests[0].resolve(s);await p;
 const r=h.capture.recorder,oldStop=r.onstop;r.emitData();h.capture.finish();h.capture.cancel();oldStop();
 assert.equal(h.clips.length,0);assert.equal(s.track.stops,1);assert.equal(h.capture.phase,'idle')
});
test('double start does not start a second media request; denial returns idle',async()=>{
 const h=harness(),p1=h.capture.begin();assert.equal(await h.capture.begin(),false);assert.equal(h.requests.length,1);
 h.requests[0].reject(new Error('denied'));assert.equal(await p1,false);assert.equal(h.capture.phase,'idle');assert.match(h.errors[0],/denied/)
});
test('timer finishes the recording and size limit discards oversized data',async()=>{
 const h=harness();let p=h.capture.begin();h.requests[0].resolve(stream());await p;let r=h.capture.recorder;
 r.emitData();h.timers[0]();assert.equal(h.capture.phase,'finishing');r.emitStop();assert.equal(h.clips.length,1);
 p=h.capture.begin();const s=stream();h.requests[1].resolve(s);await p;r=h.capture.recorder;r.emitData('123456789012345678901234567890');
 assert.equal(h.capture.phase,'idle');assert.equal(s.track.stops,1);assert.match(h.errors.at(-1),/too large/);assert.equal(h.clips.length,1)
});
test('unexpected recorder stop is discarded and returns idle',async()=>{
 const h=harness(),p=h.capture.begin(),s=stream();h.requests[0].resolve(s);await p;
 h.capture.recorder.emitStop();assert.equal(h.capture.phase,'idle');assert.equal(h.clips.length,0);assert.equal(s.track.stops,1)
});
