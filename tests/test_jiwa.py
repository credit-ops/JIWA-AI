import base64
import io
import json
import os
import threading
import time
import unittest
import urllib.request
import urllib.error
from http.server import ThreadingHTTPServer
from desktop import Action, Window, local_intent,validate_action, WindowsDesktop
from provider import Provider
from server import App, Problem, handler_factory

class FakeDesktop:
    supported=True
    def __init__(self):self.actions=[];self.w=Window(123,'Test Calculator',7)
    def windows(self):return [self.w]
    def execute(self,action):
        validate_action(action)
        if action.window and action.window!=self.w:raise RuntimeError('Window changed')
        self.actions.append(action)
        return 'done'

class FakeProvider:
    calls=[]
    def __init__(self,key=None,model=None,transcribe_model=None):
        self.key=key if key is not None else 'fake-test-key'
        self.model=model or 'mock-vision';self.transcribe_model=transcribe_model or 'mock-audio'
    def chat(self,text,history,image=None,propose=False):
        self.calls.append(('chat',text,history,image));return ('Mock answer','open calculator') if propose else 'Mock answer'
    def transcribe(self,audio,mime):
        self.calls.append(('audio',audio,mime));return 'Open calculator'

class TestActions(unittest.TestCase):
    def test_original_commands(self):
        for text,expected in [('Hey Jiwa, open calculator','calculator'),('Chrome kholo','chrome'),('Excel kholo','excel'),('Downloads kholo','downloads')]:
            _,action,known=local_intent(text);self.assertTrue(known);self.assertEqual(action.target,expected);validate_action(action)
        self.assertIn('time',local_intent('time batao')[0])
    def test_english_time_transcripts(self):
        for text in ["What time is it?", "What's the time?", "What’s the time right now?",
                     "Hey Jiwa, what's the current time?", "Please tell me the time.",
                     "Tell me   the current time!", "Can you tell me what time it is?",
                     "What is the time now?", "time now", "What time is it currently?"]:
            with self.subTest(text=text):
                reply,action,known=local_intent(text)
                self.assertTrue(known);self.assertIsNone(action)
                self.assertRegex(reply,r"The time is \d{1,2}:\d{2} (?:AM|PM) \(local time\)")
    def test_time_is_not_generic_intent(self):
        for text in ["time in Tokyo", "set an alarm for 8 PM", "what time is it tomorrow", "time and open calculator"]:
            self.assertFalse(local_intent(text)[2],text)
        for text in ["Abhi time kya hai?", "Jiwa, kitne baje hain?", "अभी कितने बजे हैं।"]:
            reply,action,known=local_intent(text)
            self.assertTrue(known);self.assertIn("local time",reply);self.assertIsNone(action)
    def test_hinglish_chrome_and_search(self):
        for text in ["Chrome kholo.", "Jiwa, Google Chrome open karo!", "Chrome ko khol do", "क्रोम खोलो।"]:
            a=local_intent(text)[1];self.assertEqual(a.target,"chrome",text);validate_action(a)
        for text,query in [("Google par Delhi weather search karo.","Delhi weather"),
          ("Google pe search karo Delhi restaurants","Delhi restaurants"),
          ("Delhi weather google par search karo","Delhi weather"),
          ("Google per Delhi weather search kar do!","Delhi weather"),
          ("गूगल पर दिल्ली का मौसम सर्च करो।","दिल्ली का मौसम")]:
            a=local_intent(text)[1];self.assertEqual(a.kind,"search");self.assertEqual(a.query,query,text);validate_action(a)
    def test_search_is_data(self):
        a=local_intent('search Delhi weather & shutdown')[1]
        self.assertEqual(a.kind,'search');self.assertEqual(a.query,'Delhi weather & shutdown')
    def test_not_shell(self):
        for text in ['open powershell','open calculator & shutdown','delete downloads','close everything','open C:\\test.exe']:
            self.assertIsNone(local_intent(text)[1],text)
        with self.assertRaises(ValueError):validate_action(Action('open','cmd.exe'))
    def test_window_selection(self):
        self.assertIsNone(local_intent('maximize selected window')[1])
        w=Window(2,'Calculator',3);a=local_intent('maximize selected window',w)[1];self.assertEqual(a.window,w)
        validate_action(a)
    @unittest.skipUnless(os.name!='nt','Non-Windows guard only')
    def test_non_windows_guard(self):
        with self.assertRaises(RuntimeError):WindowsDesktop().execute(Action('open','calculator'))

class TestSession(unittest.TestCase):
    def setUp(self):
        FakeProvider.calls=[];self.desktop=FakeDesktop();self.app=App(self.desktop,FakeProvider)
        self.session=self.app.handle('/api/start',{})['session']
    def call(self,path,**data):return self.app.handle('/api/'+path,{'session':self.session,**data})
    def test_start_again_requires_reset(self):
        with self.assertRaises(Problem):self.app.handle('/api/start',{})
        self.assertNotEqual(self.session,self.app.handle('/api/start',{'reset':True})['session'])
        with self.assertRaises(Problem):self.call('ask',text='time',mode='local')
    def test_approval_required_and_one_time(self):
        d=self.call('ask',text='open calculator',mode='local');self.assertEqual(self.desktop.actions,[])
        with self.assertRaises(Problem):self.call('approve',approval='wrong')
        self.call('approve',approval=d['approval']);self.assertEqual(len(self.desktop.actions),1)
        with self.assertRaises(Problem):self.call('approve',approval=d['approval'])
    def test_cancel_and_expiry(self):
        d=self.call('ask',text='Chrome kholo',mode='local');self.call('cancel')
        with self.assertRaises(Problem):self.call('approve',approval=d['approval'])
        d=self.call('ask',text='Chrome kholo',mode='local');p=self.app.pending;self.app.pending=(p[0],time.monotonic()-1,p[2])
        with self.assertRaises(Problem):self.call('approve',approval=d['approval'])
        self.assertFalse(self.desktop.actions)
    def test_stop_clears_state(self):
        d=self.call('ask',text='open excel',mode='local');self.call('stop')
        self.assertIsNone(self.app.provider);self.assertIsNone(self.app.pending)
        with self.assertRaises(Problem):self.call('approve',approval=d['approval'])
    def test_stale_window(self):
        self.call('windows');d=self.call('ask',text='focus selected window',window='123',mode='local')
        self.desktop.w=Window(123,'Different title',7)
        with self.assertRaises(RuntimeError):self.call('approve',approval=d['approval'])
    def test_no_provider_without_consent(self):
        with self.assertRaises(Problem):self.call('ask',text='hello',mode='ai')
        with self.assertRaises(Problem):self.call('transcribe',audio='data:audio/webm;base64,YWJj',mime='audio/webm')
        self.call('ask',text='time',mode='local')
        self.assertEqual(FakeProvider.calls,[])
    def test_screen_consent_and_history(self):
        img=b'\xff\xd8test\xff\xd9';encoded='data:image/jpeg;base64,'+base64.b64encode(img).decode()
        with self.assertRaises(Problem):self.call('ask',text='screen?',mode='ai',image=encoded,consent=True)
        self.call('ask',text='screen?',mode='ai',image=encoded,consent=True,screen_consent=True)
        self.call('ask',text='follow up',mode='ai',consent=True)
        self.assertEqual(FakeProvider.calls[0][3],img);self.assertIsNone(FakeProvider.calls[1][3])
        self.assertEqual(FakeProvider.calls[1][2][0]['content'],'screen?')
        self.assertFalse(self.desktop.actions)
    def test_ai_proposal_needs_approval(self):
        d=self.call('ask',text='Please open calculator',mode='ai',consent=True,propose_action=True)
        self.assertEqual(self.desktop.actions,[]);self.assertIn('approval',d)
        self.call('approve',approval=d['approval']);self.assertEqual(self.desktop.actions[0].target,'calculator')
        self.app.provider.chat=lambda *args,**kwargs:('Mock','open powershell')
        d=self.call('ask',text='open powershell',mode='ai',consent=True,propose_action=True)
        self.assertNotIn('approval',d)
    def test_transcript_never_runs_command(self):
        d=self.call('transcribe',audio='data:audio/webm;base64,YWJj',mime='audio/webm',consent=True)
        self.assertEqual(d['transcript'],'Open calculator');self.assertFalse(self.desktop.actions);self.assertIsNone(self.app.pending)
    def test_media_validation_and_key_clear(self):
        with self.assertRaises(Problem):self.call('ask',text='x',mode='ai',consent=True,screen_consent=True,image='data:image/jpeg;base64,YWJj')
        d=self.call('config',clear_key=True,model='mock',transcribe_model='mock')
        self.assertFalse(d['configured']);self.assertNotIn('key',d)
    def test_smart_route_is_pure_and_local_time_offline(self):
        for text in ["What's the time?", "Chrome kholo.", "Google par GST search karo"]:
            self.assertEqual(self.call('route',text=text)['mode'],'local')
        self.assertEqual(self.call('route',text='Explain accounting')['mode'],'ai')
        self.assertFalse(self.desktop.actions);self.assertFalse(FakeProvider.calls);self.assertIsNone(self.app.pending)
        self.assertIn('The time is',self.call('ask',text="What’s the time?",mode='local')['reply'])
        self.assertFalse(FakeProvider.calls)
    def test_hinglish_search_needs_exact_preview_and_one_time_approval(self):
        for text,kind,value in [('Chrome kholo','open','chrome'),('Google par Delhi weather search karo','search','Delhi weather')]:
            d=self.call('ask',text=text,mode='local')
            self.assertIn(value,d['action'])
            count=len(self.desktop.actions);self.call('approve',approval=d['approval'])
            self.assertEqual(len(self.desktop.actions),count+1)
            a=self.desktop.actions[-1];self.assertEqual(a.kind,kind);self.assertEqual(a.target if kind=='open' else a.query,value)
            with self.assertRaises(Problem):self.call('approve',approval=d['approval'])
    def test_cancel_invalidates_inflight_ai_proposal(self):
        started=threading.Event();release=threading.Event();errors=[]
        def mock(*args,**kwargs):started.set();release.wait(2);return 'late','open chrome'
        self.app.provider.chat=mock
        def work():
            try:self.call('ask',text='open Chrome',mode='ai',consent=True,propose_action=True)
            except Exception as e:errors.append(e)
        t=threading.Thread(target=work);t.start();self.assertTrue(started.wait(1))
        self.call('cancel');release.set();t.join(2)
        self.assertTrue(errors and isinstance(errors[0],Problem));self.assertFalse(self.app.history);self.assertIsNone(self.app.pending);self.assertFalse(self.desktop.actions)
    def test_restart_rejects_late_transcript(self):
        started=threading.Event();release=threading.Event();errors=[]
        def mock(*args):started.set();release.wait(2);return 'late transcript'
        self.app.provider.transcribe=mock
        def work():
            try:self.call('transcribe',audio='data:audio/webm;base64,YWJj',mime='audio/webm',consent=True)
            except Exception as e:errors.append(e)
        t=threading.Thread(target=work);t.start();self.assertTrue(started.wait(1))
        self.call('stop');new=self.app.handle('/api/start',{})['session'];release.set();t.join(2)
        self.assertTrue(errors and isinstance(errors[0],Problem));self.assertEqual(self.app.session,new);self.assertFalse(self.app.busy);self.assertIsNone(self.app.pending)
    def test_stop_invalidates_inflight_response(self):
        started=threading.Event();release=threading.Event();errors=[]
        def mock(*args):started.set();release.wait(2);return 'after stop'
        self.app.provider.chat=mock
        def work():
            try:self.call('ask',text='hello',mode='ai',consent=True)
            except Exception as e:errors.append(e)
        t=threading.Thread(target=work);t.start();self.assertTrue(started.wait(1));self.call('stop');release.set();t.join(2)
        self.assertTrue(errors and isinstance(errors[0],Problem));self.assertFalse(self.app.history)

class TestProvider(unittest.TestCase):
    def test_payload_and_audio(self):
        class Opener:
            def __init__(self):self.requests=[]
            def open(self,req,timeout):
                self.requests.append(req)
                if req.full_url.endswith('transcriptions'):return io.BytesIO(b'{"text":"hello"}')
                return io.BytesIO(b'{"choices":[{"message":{"content":"answer"}}]}')
        opener=Opener();p=Provider(key='test-key',model='mock',transcribe_model='mock-audio',opener=opener)
        self.assertEqual(p.chat('screen?',[],b'jpeg'),'answer')
        req=opener.requests[0];d=json.loads(req.data)
        self.assertEqual(req.full_url,'https://api.openai.com/v1/chat/completions')
        self.assertFalse(d['store']);self.assertEqual(d['messages'][-1]['content'][1]['image_url']['url'],'data:image/jpeg;base64,anBlZw==')
        self.assertEqual(p.transcribe(b'abc','audio/webm'),'hello')
        self.assertIn(b'filename="voice.webm"',opener.requests[1].data)
        self.assertIn(b'abc',opener.requests[1].data)
    def test_missing_key(self):
        with self.assertRaises(ValueError):Provider(key='').chat('hi',[])

class TestHTTP(unittest.TestCase):
    def setUp(self):
        self.app=App(FakeDesktop(),FakeProvider)
        self.server=ThreadingHTTPServer(('127.0.0.1',0),lambda *a:handler_factory(self.app,self.server.server_port)(*a))
        self.base='http://127.0.0.1:'+str(self.server.server_port)
        self.thread=threading.Thread(target=self.server.serve_forever,daemon=True);self.thread.start()
    def tearDown(self):self.server.shutdown();self.server.server_close();self.thread.join()
    def post(self,origin,token,path='/api/start',body=None):
        req=urllib.request.Request(self.base+path,data=json.dumps(body or {}).encode(),headers={'Origin':origin,'X-Jiwa-Token':token,'Content-Type':'application/json'})
        return urllib.request.urlopen(req,timeout=2)
    def test_http_origin_token_and_page(self):
        with urllib.request.urlopen(self.base+'/') as r:
            self.assertIn(self.app.token.encode(),r.read());self.assertEqual(r.headers['Cache-Control'],'no-store')
            self.assertIn("frame-ancestors 'none'",r.headers['Content-Security-Policy'])
        for origin,token in [('https://evil.example',self.app.token),(self.base,'wrong'),('',self.app.token)]:
            with self.assertRaises(urllib.error.HTTPError) as cm:self.post(origin,token)
            self.assertEqual(cm.exception.code,403)
        with self.post(self.base,self.app.token) as r:self.assertTrue(json.load(r)['session'])
    def test_only_explicit_assets(self):
        with self.assertRaises(urllib.error.HTTPError) as cm:urllib.request.urlopen(self.base+'/server.py')
        self.assertEqual(cm.exception.code,404)
if __name__=='__main__':unittest.main()
