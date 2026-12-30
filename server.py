"""JIWA localhost host. All requests and desktop actions originate from an active UI session."""
import argparse
import base64
import binascii
import json
import mimetypes
import os
from pathlib import Path
import secrets
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from desktop import WindowsDesktop,local_intent,validate_action
from provider import Provider

ROOT=Path(__file__).resolve().parent
MAX_BODY=12_000_000
class Problem(Exception):
    def __init__(self,msg,status=400):super().__init__(msg);self.status=status

def decode_data(value,mime,max_bytes):
    if not isinstance(value,str) or not value.startswith('data:'+mime+';base64,'):raise Problem('Invalid media format.')
    try:data=base64.b64decode(value.split(',',1)[1],validate=True)
    except (ValueError,binascii.Error):raise Problem('Invalid media encoding.') from None
    if not 0<len(data)<=max_bytes:raise Problem('Media is empty or too large.')
    if mime=='image/jpeg' and not (data.startswith(b'\xff\xd8') and data.endswith(b'\xff\xd9')):raise Problem('Invalid JPEG.')
    return data

class App:
    def __init__(self,desktop=None,provider_factory=Provider):
        self.desktop=desktop if desktop is not None else WindowsDesktop()
        self.make_provider=provider_factory;self.lock=threading.RLock();self.token=secrets.token_urlsafe(32)
        self.session=None;self.pending=None;self.windows={};self.history=[];self.provider=None;self.busy=False;self.turn_epoch=0
    def _status(self):
        return {'configured':bool(self.provider and self.provider.key),'model':self.provider.model if self.provider else '',
                'transcribe_model':self.provider.transcribe_model if self.provider else '',
                'windows_supported':self.desktop.supported}
    def _require(self,data):
        if not self.session or data.get('session')!=self.session:raise Problem('Start a session first.',409)
    def _reset(self):
        self.session=None;self.pending=None;self.windows={};self.history=[];self.provider=None;self.busy=False;self.turn_epoch=0
    def handle(self,path,data):
        if not isinstance(data,dict):raise Problem('JSON object required.')
        with self.lock:
            if path=='/api/start':
                if self.session:
                    if data.get('reset') is not True:raise Problem('A session is already active. Stop it before starting another.',409)
                    self._reset()
                self.provider=self.make_provider();self.session=secrets.token_urlsafe(24)
                return {'session':self.session,**self._status()}
            self._require(data)
            if path=='/api/stop':self._reset();return {'reply':'Session stopped.'}
            if path=='/api/config':
                if self.busy:raise Problem('Wait for the current provider call.',409)
                key=data.get('key','');model=data.get('model','');transcribe=data.get('transcribe_model','')
                if not all(isinstance(v,str) for v in (key,model,transcribe)) or len(key)>500:raise Problem('Invalid configuration.')
                if data.get('clear_key') is True:key=''
                elif not key:key=self.provider.key
                self.provider=self.make_provider(key=key,model=model or self.provider.model,transcribe_model=transcribe or self.provider.transcribe_model)
                self.history=[];self.pending=None;self.turn_epoch+=1;return self._status()
            if path=='/api/windows':
                self.pending=None;self.turn_epoch+=1
                ws=self.desktop.windows()
                self.windows={str(w.id):w for w in ws}
                return {'windows':[{'id':str(w.id),'title':w.title} for w in ws]}
            if path=='/api/cancel':
                self.pending=None;self.turn_epoch+=1;return {'reply':'Action cancelled.'}
            if path=='/api/route':
                text=data.get('text','')
                if not isinstance(text,str) or not 0<len(text.strip())<=6000:raise Problem('Enter a message (1–6000 characters).')
                w=self.windows.get(str(data.get('window','')))
                # A pure local classification. No approval token, action, or provider call.
                _,_,known=local_intent(text,w)
                return {'mode':'local' if known else 'ai'}
            if path=='/api/approve':
                p=self.pending
                if not p or data.get('approval')!=p[0]:raise Problem('No matching pending action.',409)
                self.pending=None
                if time.monotonic()>p[1]:raise Problem('Approval expired. Request the action again.',409)
                validate_action(p[2]);return {'reply':self.desktop.execute(p[2])}
            if path not in {'/api/ask','/api/transcribe'}:raise Problem('Not found.',404)
            if self.busy:raise Problem('A provider request is already running.',409)
            self.pending=None
            if path=='/api/ask':
                text=data.get('text','')
                if not isinstance(text,str) or not 0<len(text.strip())<=6000:raise Problem('Enter a message (1–6000 characters).')
                mode=data.get('mode')
                if mode not in ('local','ai'):raise Problem('Invalid mode.')
                if mode=='local':
                    if data.get('image'):raise Problem('Screenshots require AI mode and explicit consent.')
                    w=self.windows.get(str(data.get('window','')))
                    reply,action,_=local_intent(text,w)
                    if not action:return {'reply':reply}
                    validate_action(action)
                    aid=secrets.token_urlsafe(24);self.pending=(aid,time.monotonic()+60,action)
                    return {'reply':reply,'approval':aid,'action':action.description(),'expires_seconds':60}
                if data.get('consent') is not True:raise Problem('Explicit consent required before sending text to OpenAI.',403)
                image=None
                if data.get('image'):
                    if data.get('screen_consent') is not True:raise Problem('Screenshot consent required.',403)
                    image=decode_data(data['image'],'image/jpeg',2_500_000)
                history=[dict(m) for m in self.history]
                propose=data.get('propose_action') is True
                selected=self.windows.get(str(data.get('window','')))
            else:
                if data.get('consent') is not True:raise Problem('Explicit audio consent required.',403)
                mime=data.get('mime')
                if mime not in ('audio/webm','audio/ogg','audio/mp4','audio/wav'):raise Problem('Unsupported recording format.')
                audio=decode_data(data.get('audio'),mime,7_000_000)
            generation=self.session;provider=self.provider;self.busy=True;self.turn_epoch+=1;epoch=self.turn_epoch
        # No lock during network; Stop can invalidate this generation.
        try:
            if path=='/api/ask':
                if propose:
                    answer,command=provider.chat(text,history,image,propose=True)
                else:
                    answer=provider.chat(text,history,image);command=None
                result={'reply':answer}
            else:result={'transcript':provider.transcribe(audio,mime)}
            with self.lock:
                if self.session!=generation or self.turn_epoch!=epoch:raise Problem('Session ended or request cancelled; result discarded.',409)
                if path=='/api/ask':
                    # Store text only. Never retain or replay screenshot bytes.
                    self.history=(self.history+[{'role':'user','content':text},{'role':'assistant','content':answer}])[-8:]
                    if propose and command:
                        _,action,_=local_intent(command,selected)
                        if action:
                            validate_action(action);aid=secrets.token_urlsafe(24)
                            self.pending=(aid,time.monotonic()+60,action)
                            result.update(approval=aid,action=action.description(),expires_seconds=60)
                        else:result['reply']+=' (No permitted desktop action was queued; choose a supported command and target.)'
            return result
        finally:
            with self.lock:
                if self.session==generation:self.busy=False

def handler_factory(app,port):
    host=f'127.0.0.1:{port}';origin='http://'+host
    files={'/':'index.html','/app.js':'app.js','/voice.js':'voice.js','/style.css':'style.css'}
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*args):pass # no transcripts, media, keys or titles on disk
        def _reply(self,status,body,ctype='application/json; charset=utf-8'):
            if isinstance(body,dict):body=json.dumps(body,ensure_ascii=False).encode()
            self.send_response(status);self.send_header('Content-Type',ctype);self.send_header('Content-Length',str(len(body)))
            self.send_header('Cache-Control','no-store');self.send_header('X-Content-Type-Options','nosniff')
            self.send_header('X-Frame-Options','DENY');self.send_header('Referrer-Policy','no-referrer')
            self.send_header('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
            self.end_headers()
            try:self.wfile.write(body)
            except (BrokenPipeError,ConnectionResetError):pass
        def do_GET(self):
            if self.headers.get('Host')!=host or self.path not in files:return self._reply(404,{'error':'Not found.'})
            p=ROOT/'web'/files[self.path];body=p.read_bytes()
            if self.path=='/':body=body.replace(b'__SESSION_TOKEN__',app.token.encode())
            typ={'/':'text/html','/app.js':'text/javascript','/voice.js':'text/javascript','/style.css':'text/css'}[self.path]+'; charset=utf-8'
            self._reply(200,body,typ)
        def do_POST(self):
            if self.headers.get('Host')!=host or self.headers.get('Origin')!=origin or not secrets.compare_digest(self.headers.get('X-Jiwa-Token',''),app.token):
                return self._reply(403,{'error':'Forbidden.'})
            if self.headers.get('Content-Type')!='application/json':return self._reply(415,{'error':'JSON required.'})
            try:
                n=int(self.headers.get('Content-Length','0'))
                if not 0<n<=MAX_BODY:raise Problem('Invalid request size.',413)
                data=json.loads(self.rfile.read(n))
                result=app.handle(self.path,data);self._reply(200,result)
            except Problem as e:self._reply(e.status,{'error':str(e)})
            except (ValueError,TypeError,KeyError):self._reply(400,{'error':'Invalid request or configuration.'})
            except (RuntimeError,OSError) as e:self._reply(400,{'error':str(e)[:500] if isinstance(e,RuntimeError) else 'Windows could not complete that operation. Check the application is installed.'})
            except Exception:self._reply(500,{'error':'Unexpected local error. No automatic retry was attempted.'})
    return Handler

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--port',type=int,default=8765);parser.add_argument('--no-browser',action='store_true')
    args=parser.parse_args()
    if not 1024<=args.port<=65535:parser.error('Port must be 1024–65535.')
    try:server=ThreadingHTTPServer(('127.0.0.1',args.port),handler_factory(App(),args.port))
    except OSError:raise SystemExit('Port is busy. Close the old JIWA server or run: python server.py --port 8766')
    address=f'http://127.0.0.1:{args.port}';print('JIWA running at '+address+'. Keep this window open; Ctrl+C exits.',flush=True)
    if not args.no_browser:webbrowser.open(address)
    try:server.serve_forever()
    except KeyboardInterrupt:print('\nJIWA stopped.')
    finally:server.server_close()
if __name__=='__main__':main()
