"""Narrow Windows desktop adapter. No filesystem scanning, shell commands or hooks."""
from dataclasses import dataclass, asdict
import ctypes
import os
from pathlib import Path
import re
import subprocess
import sys
import unicodedata
from urllib.parse import quote_plus
from datetime import datetime

@dataclass(frozen=True)
class Window:
    id: int
    title: str
    pid: int

@dataclass(frozen=True)
class Action:
    kind: str
    target: str
    query: str = ''
    window: Window | None = None
    def description(self):
        if self.kind == 'search':
            return f'Open Google and send search query: {self.query}'
        return f'{self.kind.capitalize()}: {self.target}'

ALIASES = {'calculator':'calculator','calc':'calculator','notepad':'notepad','paint':'paint',
           'explorer':'explorer','file explorer':'explorer','excel':'excel','word':'word','chrome':'chrome',
           'google chrome':'chrome','chrome browser':'chrome','google chrome browser':'chrome','chrome ko':'chrome','spotify':'spotify','edge':'edge','downloads':'downloads','documents':'documents','desktop':'desktop',
           'कैलकुलेटर':'calculator','नोटपैड':'notepad','डाउनलोड्स':'downloads','क्रोम':'chrome','गूगल क्रोम':'chrome'}
WINDOW_ACTIONS = {'focus','maximize','minimize','restore','left','right'}
WINDOW_COMMANDS = {'focus selected window':'focus','switch to selected window':'focus',
 'maximize selected window':'maximize','minimize selected window':'minimize','restore selected window':'restore',
 'move selected window left':'left','move selected window right':'right',
 'selected window maximize karo':'maximize','selected window minimize karo':'minimize',
 'selected window left karo':'left','selected window right karo':'right','selected window focus karo':'focus',
 'selected window restore karo':'restore'}

def normalize_command(text):
    # Speech-to-text often adds punctuation and uses typographic apostrophes.
    text=unicodedata.normalize('NFKC',text).translate(str.maketrans({'’':"'",'‘':"'",'“':'"','”':'"'}))
    text=re.sub(r'^(?:hey\s+)?jiwa(?:[\s,!:]+|$)','',text.strip(),flags=re.I).strip()
    return text, re.sub(r'\s+',' ',text).strip().rstrip('?.!।…').strip().casefold()

TIME_ENGLISH={
    'time','current time','local time','what time is it',"what's the time",'what is the time',
    "what's the current time",'what is the current time','what time is it now','what time is it right now',
    'what is the time now','what is time now','what’s time now',"what's the time now",'tell me the time','tell me the current time',
    'tell me current time','tell me time','tell the time','what time is it please','what is current time','tell me what time it is','show me the time','show current time','time now',
    'can you tell me the time','could you tell me the time','can you tell me what time it is',
    'do you know what time it is','what time is it currently','what is the local time','what is the time right now',
    "what's the time right now",'give me the current time','tell me the time now'
}
TIME_HINGLISH={
    'time batao','time bata do','time bataiye','time kya hai','abhi time kya hai','abhi kitne baje hain',
    'kitne baje hain','kitna time hua hai','abhi kitna time hua hai','abhi kitne baj rahe hain',
    'kitne baj rahe hain','समय बताओ','अभी कितने बजे हैं','क्या समय हुआ है','टाइम बताओ','टाइम क्या है'
}
def local_intent(text, window=None):
    text,low=normalize_command(text)
    # Only match complete time requests; never treat future time-zone/alarm queries
    # or compound commands as a current clock read.
    clock=low
    clock=re.sub(r'^please[ ,]+','',clock)
    if clock.endswith(' please'):clock=clock[:-7].rstrip()
    clock=clock.strip(' ,')
    if clock in TIME_ENGLISH or clock in TIME_HINGLISH:
        stamp=datetime.now().strftime('%I:%M %p').lstrip('0')
        if clock in TIME_HINGLISH:return f'Abhi local time {stamp} hai.',None,True
        return f'The time is {stamp} (local time).',None,True
    if low in {'help','commands','what can you do'}:
        return 'Try opening an app, Google search, time, or controlling a selected window. For conversation and screen analysis, choose AI mode.', None, True
    if low in WINDOW_COMMANDS:
        if not window: return 'Refresh windows and select a visible window first.', None, True
        return 'Review this window action.', Action(WINDOW_COMMANDS[low],window.title,window=window), True
    # Search wording from Hinglish transcripts. Query remains data; it is URL-encoded
    # and never used as a shell command. Keep the exact query in the approval preview.
    clean=text.strip().rstrip('?.!।…').strip()
    search_patterns=(
        r'(?:google par|google pe|google per|गूगल पर|गूगल पे)\s+(.+?)\s+(?:search karo|search kar do|search karna|सर्च करो|सर्च कर दो|खोजो|ढूंढो)',
        r'(.+?)\s+(?:google par|google pe|google per|गूगल पर|गूगल पे)\s+(?:search karo|search kar do|सर्च करो|खोजो)',
        r'(?:google search karo|google search kar do|google par search karo|google pe search karo|google par search|google pe search|गूगल पर सर्च करो|गूगल पर खोजो)\s+(.+)',
        r'(?:google search|search google|search karo|search|google par|google pe|google per|गूगल पर|गूगल पे)\s+(.+)'
    )
    for pattern in search_patterns:
        m=re.fullmatch(pattern,clean,re.I)
        if not m:continue
        q=m[1].strip()
        if not q or len(q)>400: return 'Search must contain 1–400 characters.',None,True
        return 'Review this web search.',Action('search','Google',q),True
    m=re.fullmatch(r'(?:please\s+)?(?:open|launch|start)\s+(.+?)(?:\s+please)?|(.+?)\s+(?:open karo|open kar do|khol do|kholo|kholna|khol|chalao|खोलो|खोल दो|चलाओ)',low)
    if m:
        target=ALIASES.get((m[1] or m[2]).strip())
        if not target:return 'That app or folder is not on the supported list.',None,True
        return 'Review this desktop action.',Action('open',target),True
    return 'Try “Chrome kholo”, “open calculator”, “search Delhi weather”, or choose AI mode for conversation.',None,False

def validate_action(a):
    if not isinstance(a,Action): raise ValueError('Invalid action')
    if a.kind=='open' and a.target in ALIASES.values() and not a.query and a.window is None:return
    if a.kind=='search' and a.target=='Google' and 0<len(a.query.strip())<=400 and a.window is None:return
    if a.kind in WINDOW_ACTIONS and a.window and a.window.id>0 and a.window.pid>0 and a.target==a.window.title and not a.query:return
    raise ValueError('Action not allowed')

class WindowsDesktop:
    def __init__(self):
        self.supported=sys.platform=='win32'
        if not self.supported:return
        from ctypes import wintypes as w
        self.w=w; self.u=ctypes.WinDLL('user32',use_last_error=True)
        self.callback=ctypes.WINFUNCTYPE(w.BOOL,w.HWND,w.LPARAM)
        signatures={
         'EnumWindows':([self.callback,w.LPARAM],w.BOOL), 'IsWindowVisible':([w.HWND],w.BOOL),
         'GetWindowTextW':([w.HWND,w.LPWSTR,ctypes.c_int],ctypes.c_int),
         'GetWindowThreadProcessId':([w.HWND,ctypes.POINTER(w.DWORD)],w.DWORD),
         'ShowWindow':([w.HWND,ctypes.c_int],w.BOOL),'SetForegroundWindow':([w.HWND],w.BOOL),
         'GetForegroundWindow':([],w.HWND),'MoveWindow':([w.HWND,ctypes.c_int,ctypes.c_int,ctypes.c_int,ctypes.c_int,w.BOOL],w.BOOL),
         'MonitorFromWindow':([w.HWND,w.DWORD],w.HANDLE), 'GetMonitorInfoW':([w.HANDLE,ctypes.c_void_p],w.BOOL),
         'IsZoomed':([w.HWND],w.BOOL),'IsIconic':([w.HWND],w.BOOL)}
        for name,(args,result) in signatures.items():
            fn=getattr(self.u,name);fn.argtypes=args;fn.restype=result
        try: self.u.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
        except Exception:pass
    def _require(self):
        if not self.supported:raise RuntimeError('Desktop actions are available only on Windows 10/11.')
    def _window(self,hwnd):
        if not self.u.IsWindowVisible(hwnd):return None
        buf=ctypes.create_unicode_buffer(512)
        if not self.u.GetWindowTextW(hwnd,buf,len(buf)):return None
        pid=self.w.DWORD();self.u.GetWindowThreadProcessId(hwnd,ctypes.byref(pid))
        if not buf.value.strip() or not pid.value:return None
        return Window(int(hwnd),buf.value.strip(),pid.value)
    def windows(self):
        self._require(); result=[]
        @self.callback
        def callback(hwnd,lp):
            w=self._window(hwnd)
            if w:result.append(w)
            return len(result)<100
        self.u.EnumWindows(callback,0)
        return result
    def execute(self,a):
        validate_action(a);self._require()
        if a.kind=='search':os.startfile('https://www.google.com/search?q='+quote_plus(a.query));return 'Windows accepted the search launch.'
        if a.kind=='open':
            target=a.target
            if target in {'downloads','documents','desktop'}:
                # Windows Known Folders: use Explorer shell namespace, respects redirection.
                names={'downloads':'shell:Downloads','documents':'shell:Personal','desktop':'shell:Desktop'}
                os.startfile(names[target]);return f'Windows accepted opening {target}.'
            if target in {'edge','spotify'}:
                os.startfile({'edge':'microsoft-edge:','spotify':'spotify:'}[target]);return f'Windows accepted opening {target}.'
            fixed={'calculator':'calc.exe','notepad':'notepad.exe','paint':'mspaint.exe','explorer':'explorer.exe'}
            if target in fixed:
                path=Path(os.environ.get('SystemRoot',r'C:\Windows'))/'System32'/fixed[target]
                # Do not search working-directory for executable or invoke shell.
                subprocess.Popen([str(path)],cwd=str(path.parent));return f'Windows accepted opening {target}.'
            # Look up only this explicitly requested installed app, never scan files.
            import winreg
            name={'chrome':'chrome.exe','excel':'excel.exe','word':'winword.exe'}[target]
            registry_key=r'Software\Microsoft\Windows\CurrentVersion\App Paths'+'\\'+name
            for hive in (winreg.HKEY_CURRENT_USER,winreg.HKEY_LOCAL_MACHINE):
                for view in (winreg.KEY_WOW64_64KEY,winreg.KEY_WOW64_32KEY):
                    try:
                        with winreg.OpenKey(hive,registry_key,0,winreg.KEY_READ|view) as k:
                            raw,_=winreg.QueryValueEx(k,'')
                        path=Path(os.path.expandvars(raw.strip('"')))
                        if path.is_absolute() and path.name.lower()==name and path.is_file():
                            subprocess.Popen([str(path)],cwd=str(path.parent))
                            return f'Windows accepted opening {target}.'
                    except OSError:pass
            if target=='chrome':
                # Exact conventional install paths only; no directory traversal or search.
                for env in ('ProgramFiles','ProgramFiles(x86)','LOCALAPPDATA'):
                    root=os.environ.get(env)
                    if not root:continue
                    path=Path(root)/'Google'/'Chrome'/'Application'/'chrome.exe'
                    if path.is_absolute() and path.is_file():
                        subprocess.Popen([str(path)],cwd=str(path.parent))
                        return 'Windows accepted opening chrome.'
            raise RuntimeError(f'{target} was not found in supported Windows install locations. Open it manually.')
        hwnd=a.window.id
        if self._window(hwnd)!=a.window:raise RuntimeError('Window changed or closed. Refresh, select and approve again.')
        if a.kind=='minimize':
            self.u.ShowWindow(hwnd,6)
            if not self.u.IsIconic(hwnd):raise RuntimeError('Windows did not confirm minimize.')
            return 'Window minimized.'
        if a.kind=='maximize':self.u.ShowWindow(hwnd,3)
        elif a.kind in {'restore','left','right'} or self.u.IsIconic(hwnd):self.u.ShowWindow(hwnd,9)
        if a.kind=='maximize' and not self.u.IsZoomed(hwnd):raise RuntimeError('Windows did not confirm maximize.')
        if a.kind in {'left','right'}:
            class MonitorInfo(ctypes.Structure):
                _fields_=[('cbSize',self.w.DWORD),('rcMonitor',self.w.RECT),('rcWork',self.w.RECT),('dwFlags',self.w.DWORD)]
            m=MonitorInfo();m.cbSize=ctypes.sizeof(m)
            if not self.u.GetMonitorInfoW(self.u.MonitorFromWindow(hwnd,2),ctypes.byref(m)):raise RuntimeError('Display work area unavailable.')
            r=m.rcWork;half=(r.right-r.left)//2;x=r.left if a.kind=='left' else r.left+half
            width=half if a.kind=='left' else r.right-x
            if not self.u.MoveWindow(hwnd,x,r.top,width,r.bottom-r.top,True):raise RuntimeError('Windows refused to move the window.')
        self.u.SetForegroundWindow(hwnd)
        if self.u.GetForegroundWindow()!=hwnd:return 'Requested window operation was attempted, but Windows did not grant foreground focus. Select the window manually.'
        return f'Window {a.kind} action completed; foreground focus confirmed.'
