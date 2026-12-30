/* JIWA V3 local recording controller. Never uploads media. */
(function(root,factory){
  const VoiceCapture=factory();
  if(typeof module==='object'&&module.exports)module.exports=VoiceCapture;
  else root.VoiceCapture=VoiceCapture;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const MIME=['audio/webm;codecs=opus','audio/webm','audio/ogg;codecs=opus','audio/mp4','audio/wav'];
  return class VoiceCapture {
    constructor({getMedia,Recorder,makeBlob=(parts,type)=>new Blob(parts,{type}),onState=()=>{},onClip=()=>{},onError=()=>{},maxMs=60000,maxBytes=7000000,setTimer=setTimeout,clearTimer=clearTimeout}){
      Object.assign(this,{getMedia,Recorder,makeBlob,onState,onClip,onError,maxMs,maxBytes,setTimer,clearTimer});
      this.phase='idle';this.epoch=0;this.stream=null;this.recorder=null;this.timeout=null;
    }
    setPhase(phase){this.phase=phase;this.onState(phase)}
    stopTracks(stream){if(stream)for(const track of stream.getTracks())track.stop()}
    cleanup(){if(this.timeout!==null)this.clearTimer(this.timeout);this.timeout=null;const s=this.stream;this.stream=null;this.stopTracks(s)}
    async begin(){
      if(this.phase!=='idle')return false;
      if(!this.Recorder||!this.getMedia){this.onError('Recording unavailable. Use Chrome or Edge on localhost.');return false}
      const epoch=++this.epoch;this.setPhase('requesting');
      try{
        const mime=MIME.find(t=>this.Recorder.isTypeSupported(t));if(!mime)throw Error('No supported microphone recording format.');
        const s=await this.getMedia();
        if(epoch!==this.epoch||this.phase!=='requesting'){this.stopTracks(s);return false}
        this.stream=s;
        const r=new this.Recorder(s,{mimeType:mime});this.recorder=r;
        const chunks=[];let bytes=0;
        r.ondataavailable=e=>{
          if(epoch!==this.epoch||!e.data?.size)return;
          bytes+=e.data.size;
          if(bytes>this.maxBytes){this.cancel();this.onError('Recording too large. Try a shorter message.');return}
          chunks.push(e.data)
        };
        r.onerror=()=>{if(epoch===this.epoch){this.cancel();this.onError('Microphone recording failed.')}};
        r.onstop=()=>{
          if(epoch!==this.epoch)return;
          if(this.phase!=='finishing'){this.cancel();this.onError('Microphone recording stopped unexpectedly.');return}
          this.cleanup();this.recorder=null;
          const type=(r.mimeType||mime).split(';')[0],clip=this.makeBlob(chunks,type);
          this.setPhase('idle');
          if(clip.size>0&&clip.size<=this.maxBytes&&MIME.some(x=>x.split(';')[0]===type))this.onClip(clip);
          else this.onError('Recording empty or too large. Please try again.');
        };
        for(const track of s.getTracks())track.addEventListener?.('ended',()=>{if(epoch===this.epoch&&this.phase==='recording'){this.cancel();this.onError('Microphone disconnected.')}});
        r.start(250);this.setPhase('recording');
        this.timeout=this.setTimer(()=>this.finish(),this.maxMs);
        return true
      }catch(e){if(epoch===this.epoch){this.cancel();this.onError(e.message||'Microphone could not start.')}return false}
    }
    finish(){
      if(this.phase==='requesting'){this.cancel();return false}
      if(this.phase!=='recording')return false;
      this.setPhase('finishing');const r=this.recorder;
      try{if(r&&r.state!=='inactive'){r.stop();this.cleanup();return true}}
      catch(e){}
      this.cancel();this.onError('Recording ended unexpectedly.');return false
    }
    cancel(){
      ++this.epoch;const r=this.recorder;this.recorder=null;
      if(r&&r.state!=='inactive'){r.onstop=null;r.ondataavailable=null;r.onerror=null;try{r.stop()}catch(e){}}
      this.cleanup();this.setPhase('idle');
    }
  }
});
