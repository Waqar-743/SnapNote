"""Run the real desktop Tauri window through tauri-driver, with an isolated profile.

Usage: xvfb-run -a dbus-run-session -- python3 scripts/native-smoke.py
Requires tauri-driver, WebKitWebDriver, xclip, xdotool, Tesseract and a built app.
Linux uses a temporary profile and virtual clipboard. Windows runs only in CI with the separate test application identifier.
"""
import base64
import hashlib
import http.client
import json
import os
from pathlib import Path
import shutil
import signal
import socket
import struct
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
import uuid

WINDOWS = os.name == 'nt'
if WINDOWS and os.environ.get('SNAPNOTE_WINDOWS_CI') != '1':
    raise SystemExit('Windows native smoke tests require the isolated CI test build.')
ROOT = Path(__file__).resolve().parents[1]
ARTIFACTS = Path(os.environ.get('SNAPNOTE_TEST_ARTIFACTS', Path(tempfile.gettempdir()) / 'snapnote-native-artifacts'))
PROFILE = Path(tempfile.mkdtemp(prefix='snapnote-native-'))
ENV = dict(os.environ, XDG_DATA_HOME=str(PROFILE / 'data'), XDG_CONFIG_HOME=str(PROFILE / 'config'), WEBKIT_DISABLE_COMPOSITING_MODE='1')
(PROFILE / 'config').mkdir()
(PROFILE / 'downloads').mkdir()
(PROFILE / 'config' / 'user-dirs.dirs').write_text(f'XDG_DOWNLOAD_DIR="{PROFILE / "downloads"}"\n')
DRIVER = os.environ.get('TAURI_DRIVER') or shutil.which('tauri-driver') or '/tmp/snapnote-cargo/bin/tauri-driver'
BASE = 'http://127.0.0.1:4444'
NATIVE_BASE = 'http://127.0.0.1:4445'
LOCAL_HTTP = urllib.request.build_opener(urllib.request.ProxyHandler({}))
SESSION = None
APP_PROCESS = None
APP_LOG = None
RESULTS = []

def request(method, path, body=None, timeout=45):
    # tauri-driver translates new-session capabilities. Subsequent commands use
    # the native WebDriver endpoint directly, avoiding intermediary HTTP resets.
    endpoint = BASE if method == 'POST' and path == '/session' else NATIVE_BASE
    req = urllib.request.Request(endpoint + path, data=json.dumps(body).encode() if body is not None else None, method=method, headers={'Content-Type': 'application/json'})
    try:
        with LOCAL_HTTP.open(req, timeout=timeout) as response:
            value = json.load(response).get('value')
    except urllib.error.HTTPError as error:
        raise RuntimeError(error.read().decode()) from error
    if isinstance(value, dict) and 'error' in value:
        raise RuntimeError(value)
    return value

def command(path, body=None, method='POST'):
    return request(method, f'/session/{SESSION}/{path}', body)

def js(script, *args):
    return command('execute/sync', {'script': script, 'args': list(args)})

def invoke(name, args=None):
    result = command('execute/async', {'script': 'const done=arguments[arguments.length-1]; window.__TAURI_INTERNALS__.invoke(arguments[0],arguments[1]).then(value=>done({ok:true,value})).catch(error=>done({ok:false,error:String(error)}));', 'args': [name, args or {}]})
    if not result['ok']:
        raise RuntimeError(result['error'])
    return result.get('value')

def wait(script, expected=True, timeout=15):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        try:
            if js(script) == expected:
                return
        except (http.client.RemoteDisconnected, ConnectionResetError):
            # Retry read-only polling after a transient native-driver disconnect.
            # Never repeat a mutating UI action or an IPC command automatically.
            pass
        time.sleep(.15)
    raise AssertionError(f'Timed out: {script}; page: {js("return document.body.innerText")[:1500]}')

def reveal(selector):
    # WebKitWebDriver does not scroll nested containers (such as a dialog)
    # before interacting, so bring the target into view explicitly.
    js('document.querySelector(arguments[0]).scrollIntoView({block: "center"})', selector)
    element = command('element', {'using': 'css selector', 'value': selector})
    return element['element-6066-11e4-a52e-4f735466cecf']

def click(selector):
    command(f'element/{reveal(selector)}/click', {})

def accept_dialog():
    wait('return Boolean(document.querySelector(".app-dialog [data-dialog-confirm]"))', timeout=5)
    click('.app-dialog [data-dialog-confirm]')
    wait('return !document.querySelector(".app-dialog")', timeout=5)

def dismiss_dialog():
    wait('return Boolean(document.querySelector(".app-dialog [data-dialog-cancel]"))', timeout=5)
    click('.app-dialog [data-dialog-cancel]')
    wait('return !document.querySelector(".app-dialog")', timeout=5)

def submit_dialog_prompt(text):
    wait('return Boolean(document.querySelector(".app-dialog [data-dialog-input]"))', timeout=5)
    fill('.app-dialog [data-dialog-input]', text)
    click('.app-dialog [data-dialog-confirm]')
    wait('return !document.querySelector(".app-dialog")', timeout=5)

def powershell(code):
    encoded = base64.b64encode(code.encode('utf-16le')).decode()
    return subprocess.check_output(['powershell.exe', '-NoProfile', '-STA', '-EncodedCommand', encoded], timeout=20)

def hotkey(linux, windows):
    if WINDOWS:
        powershell('Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait(' + repr(windows) + ')')
    else:
        subprocess.run(['xdotool', 'key', '--clearmodifiers', linux], check=True)

def hold_chord(linux, vks):
    """Press a shortcut and hold it briefly, as a person does."""
    if not WINDOWS:
        return hotkey(linux, None)
    press = lambda vk, flags: f'[W.K]::keybd_event({vk}, 0, {flags}, [UIntPtr]::Zero); '
    powershell('Add-Type -Name K -Namespace W -MemberDefinition \'[DllImport("user32.dll")] '
               'public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);\'; '
               + ''.join(press(vk, 0) for vk in vks) + 'Start-Sleep -Milliseconds 120; '
               + ''.join(press(vk, 2) for vk in reversed(vks)))

def fill(selector, text):
    key = reveal(selector)
    if not WINDOWS:
        windows = subprocess.check_output(['xdotool', 'search', '--onlyvisible', '--name', '^SnapNote$']).decode().splitlines()
        subprocess.run(['xdotool', 'windowfocus', windows[0]], check=True)
        time.sleep(.15)  # Let the window manager's focus-in settle before clicking.
    for _ in range(3):
        command(f'element/{key}/click', {})
        if js('return document.activeElement === document.querySelector(arguments[0])', selector):
            break
        time.sleep(.2)
    if WINDOWS:
        # Native key input fires React's input handler when clearing to empty;
        # EdgeDriver's clear command can change only the DOM value.
        command(f'element/{key}/value', {'text': '\ue009a\ue000\ue003'})
        if text:
            command(f'element/{key}/value', {'text': text})
    else:
        subprocess.run(['xdotool', 'key', '--clearmodifiers', 'ctrl+a', 'BackSpace'], check=True)
        if text:
            subprocess.run(['xdotool', 'type', '--clearmodifiers', '--delay', '10', '--', text], check=True)
    wait(f'return document.querySelector({json.dumps(selector)}).value', text, timeout=5)

def type_text(text):
    if WINDOWS:
        # Use an encoded PowerShell command so no text is interpreted by the shell.
        escaped = ''.join('{' + c + '}' if c in '+^%~(){}' else c for c in text)
        powershell('Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait(' + repr(escaped) + ')')
    else:
        subprocess.run(['xdotool', 'type', '--clearmodifiers', '--delay', '10', '--', text], check=True)

def drag_canvas(start, end):
    rect = js('const r=document.querySelector("canvas").getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};')
    command('actions', {'actions': [{'type': 'pointer', 'id': 'mouse', 'parameters': {'pointerType': 'mouse'}, 'actions': [
        {'type': 'pointerMove', 'duration': 0, 'origin': 'viewport', 'x': int(rect['x'] + rect['width'] * start[0]), 'y': int(rect['y'] + rect['height'] * start[1])},
        {'type': 'pointerDown', 'button': 0},
        {'type': 'pointerMove', 'duration': 250, 'origin': 'viewport', 'x': int(rect['x'] + rect['width'] * end[0]), 'y': int(rect['y'] + rect['height'] * end[1])},
        {'type': 'pointerUp', 'button': 0},
    ]}]})

def clipboard(data, image=False):
    if WINDOWS:
        fixture = PROFILE / ('clipboard.png' if image else 'clipboard.txt')
        fixture.write_bytes(data if isinstance(data, bytes) else data.encode())
        path_literal = "'" + str(fixture).replace("'", "''") + "'"
        setup = 'Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; $bytes=[IO.File]::ReadAllBytes(' + path_literal + '); '
        if image:
            powershell(setup + '$stream=[IO.MemoryStream]::new($bytes); $image=[Drawing.Image]::FromStream($stream); [Windows.Forms.Clipboard]::SetImage($image); $image.Dispose(); $stream.Dispose();')
        else:
            powershell(setup + '[Windows.Forms.Clipboard]::SetText([Text.Encoding]::UTF8.GetString($bytes));')
    else:
        args = ['xclip', '-selection', 'clipboard']
        if image:
            args += ['-t', 'image/png']
        subprocess.run(args, input=data if isinstance(data, bytes) else data.encode(), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True, timeout=5)

def clipboard_text():
    if WINDOWS:
        return powershell('Add-Type -AssemblyName System.Windows.Forms; [Console]::OutputEncoding=[Text.Encoding]::UTF8; [Console]::Write([Windows.Forms.Clipboard]::GetText());').decode('utf-8-sig')
    return subprocess.check_output(['xclip', '-selection', 'clipboard', '-o']).decode()

def wait_clipboard(expected):
    end = time.monotonic() + 8
    while time.monotonic() < end:
        if clipboard_text() == expected:
            return
        time.sleep(.1)
    raise AssertionError('System clipboard did not reach the expected content')

def wait_window_count(expected, timeout=10):
    # Native window creation/destruction and WebDriver's target list settle
    # asynchronously. Observe the result without repeating a mutating command.
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        handles = command('window/handles', method='GET')
        if len(handles) == expected:
            return handles
        time.sleep(.1)
    raise AssertionError(f'Expected {expected} native windows, observed {len(handles)}')

TARGET = None
TARGET_TEXT = PROFILE / 'target.txt'
TARGET_TITLE = 'SnapNote paste target'

def start_target():
    """A plain text box in another app: pastes and expansions land here."""
    global TARGET
    TARGET_TEXT.write_text('')
    if WINDOWS:
        out = str(TARGET_TEXT).replace("'", "''")
        script = ('Add-Type -AssemblyName System.Windows.Forms; $f=New-Object Windows.Forms.Form; '
                  f"$f.Text='{TARGET_TITLE}'; $t=New-Object Windows.Forms.TextBox; $t.Multiline=$true; "
                  "$t.Dock='Fill'; $f.Controls.Add($t); "
                  f"$t.Add_TextChanged({{ [IO.File]::WriteAllText('{out}', $t.Text) }}); "
                  '$f.Add_Shown({ $f.Activate(); $t.Focus() }); [Windows.Forms.Application]::Run($f)')
        encoded = base64.b64encode(script.encode('utf-16le')).decode()
        TARGET = subprocess.Popen(['powershell.exe', '-NoProfile', '-STA', '-EncodedCommand', encoded])
    else:
        script = ('import sys, gi\ngi.require_version("Gtk", "3.0")\nfrom gi.repository import Gtk\n'
                  f'w = Gtk.Window(title="{TARGET_TITLE}"); w.set_default_size(480, 200)\n'
                  't = Gtk.TextView(); w.add(t); b = t.get_buffer()\n'
                  'b.connect("changed", lambda b: open(sys.argv[1], "w").write(b.get_text(b.get_start_iter(), b.get_end_iter(), True)))\n'
                  'w.connect("destroy", Gtk.main_quit); w.show_all(); t.grab_focus(); Gtk.main()\n')
        TARGET = subprocess.Popen([shutil.which('python3.12') or 'python3', '-c', script, str(TARGET_TEXT)], env=ENV)
    end = time.monotonic() + 20
    while not target_window() and time.monotonic() < end:
        time.sleep(.2)
    assert target_window(), 'The paste target window did not open'

def target_window():
    if WINDOWS:
        return powershell(f"$p=Get-Process | Where-Object MainWindowTitle -eq '{TARGET_TITLE}'; if ($p) {{ 'yes' }}").strip()
    found = subprocess.run(['xdotool', 'search', '--name', TARGET_TITLE], capture_output=True, text=True).stdout.split()
    return found[0] if found else None

def focus_target():
    if WINDOWS:
        powershell(f"(New-Object -ComObject WScript.Shell).AppActivate('{TARGET_TITLE}') | Out-Null")
    else:
        subprocess.run(['xdotool', 'windowfocus', '--sync', target_window()], check=True)
    time.sleep(.4)

def wait_target(expected, timeout=10):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        if TARGET_TEXT.read_text(errors='replace').replace('\r\n', '\n').endswith(expected):
            return
        time.sleep(.15)
    alerts = js('return Array.from(document.querySelectorAll("[role=alert]")).map(e=>e.innerText).join(" | ")')
    raise AssertionError(f'The other app received {TARGET_TEXT.read_text(errors="replace")!r}, expected …{expected!r}; SnapNote alerts: {alerts!r}')

def stop_target():
    global TARGET
    if TARGET and TARGET.poll() is None:
        TARGET.terminate()
        TARGET.wait(timeout=10)
    TARGET = None

def seal_for_sync(workspace, password):
    """Encrypt like SnapNote's backup format (PBKDF2-SHA256 + AES-256-GCM)."""
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    salt, iv = os.urandom(16), os.urandom(12)
    key = hashlib.pbkdf2_hmac('sha256', password.encode(), salt, 310000, 32)
    data = AESGCM(key).encrypt(iv, json.dumps(workspace).encode(), None)
    encode = lambda b: base64.b64encode(b).decode()
    return json.dumps({'format': 'snapnote-encrypted-v1', 'salt': encode(salt), 'iv': encode(iv), 'data': encode(data)})

def open_from_sync(text, password):
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    message = json.loads(text)
    if 'error' in message:
        return message
    key = hashlib.pbkdf2_hmac('sha256', password.encode(), base64.b64decode(message['salt']), 310000, 32)
    return json.loads(AESGCM(key).decrypt(base64.b64decode(message['iv']), base64.b64decode(message['data']), None))

def sync_exchange(payload):
    """Act as a second SnapNote device on the network."""
    with socket.create_connection(('127.0.0.1', 47321), timeout=60) as connection:
        body = payload.encode()
        connection.sendall(b'SNAPSYN1' + struct.pack('>Q', len(body)) + body)
        header = b''
        while len(header) < 16:
            header += connection.recv(16 - len(header))
        assert header[:8] == b'SNAPSYN1'
        length, data = struct.unpack('>Q', header[8:])[0], b''
        while len(data) < length:
            data += connection.recv(min(1 << 20, length - len(data)))
        return data.decode()

def record(name):
    RESULTS.append(name)
    print('PASS:', name, flush=True)

def new_session():
    global SESSION, APP_PROCESS, APP_LOG
    application = ROOT / 'src-tauri' / 'target' / 'debug' / ('snapnote.exe' if WINDOWS else 'snapnote')
    if WINDOWS:
        # Use Microsoft's documented attach mode. EdgeDriver's launch mode can
        # wait for DevToolsActivePort in a profile different from Tauri's profile.
        port = 9222  # Explicitly configured in the isolated Windows test build.
        app_env = dict(ENV, TAURI_WEBVIEW_AUTOMATION='true',
                       WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=f'--remote-debugging-port={port}')
        APP_LOG = open(PROFILE / 'app.log', 'a')
        APP_PROCESS = subprocess.Popen([str(application)], env=app_env, stdout=APP_LOG, stderr=APP_LOG)
        deadline = time.monotonic() + 45
        while True:
            if APP_PROCESS.poll() is not None:
                APP_LOG.flush()
                raise RuntimeError('Desktop app exited during startup: ' + (PROFILE / 'app.log').read_text(errors='replace'))
            try:
                with LOCAL_HTTP.open(f'http://127.0.0.1:{port}/json/version', timeout=2) as response:
                    json.load(response)
                break
            except (OSError, urllib.error.URLError):
                if time.monotonic() >= deadline:
                    raise RuntimeError('The desktop app did not open its isolated WebView2 automation port.')
                time.sleep(.2)
        capabilities = {'browserName': 'webview2', 'ms:edgeChromium': True,
                        'ms:edgeOptions': {'debuggerAddress': f'127.0.0.1:{port}'}}
    else:
        capabilities = {'tauri:options': {'application': str(application)}}
    value = request('POST', '/session', {'capabilities': {'alwaysMatch': capabilities}}, timeout=120 if WINDOWS else 45)
    SESSION = value['sessionId']
    command('timeouts', {'script': 30000, 'pageLoad': 30000})
    if WINDOWS:
        wait('return Boolean(window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.invoke)', timeout=25)
        assert invoke('plugin:app|identifier') == 'come.codespace.snapnote.tests', 'Refusing to test the normal Windows data profile'
    wait('return Boolean(document.querySelector(".workspace-shell, .unlock-input"))', timeout=25)

def end_session():
    global SESSION, APP_PROCESS, APP_LOG
    try:
        if SESSION:
            request('DELETE', f'/session/{SESSION}')
    finally:
        SESSION = None
        if APP_PROCESS:
            if APP_PROCESS.poll() is None:
                APP_PROCESS.terminate()
                APP_PROCESS.wait(timeout=10)
            APP_PROCESS = None
        if APP_LOG:
            APP_LOG.close()
            APP_LOG = None

log = open(PROFILE / 'driver.log', 'w')
driver_args = [DRIVER, '--port', '4444', '--native-port', '4445']
if WINDOWS and os.environ.get('EDGEWEBDRIVER'):
    driver_args += ['--native-driver', str(Path(os.environ['EDGEWEBDRIVER']) / 'msedgedriver.exe')]
driver = subprocess.Popen(driver_args, env=ENV, stdout=log, stderr=log, start_new_session=not WINDOWS)
try:
    for _ in range(100):
        try:
            request('GET', '/status')
            break
        except Exception:
            time.sleep(.1)
    new_session()
    assert js('return document.querySelector("h1").textContent') == 'Quick access'
    record('Native app opens in quick access with capture paused and no sample data')

    # The first-run starter walkthrough (issues #10/#11) appears exactly once
    # per fresh profile. Complete it through its own buttons, verify the card
    # never covers more than 30% of the window, and confirm it unmounts.
    if js('return Boolean(document.querySelector(".starter-card"))'):
        area = js('const card=document.querySelector(".starter-card").getBoundingClientRect();return card.width*card.height/(document.documentElement.clientWidth*document.documentElement.clientHeight);')
        assert area <= 0.30, area
        for _ in range(10):
            if not js('return Boolean(document.querySelector(".starter-card .button.primary"))'):
                break
            click('.starter-card .button.primary')
            time.sleep(.1)
        wait('return !document.querySelector(".starter-card")')
        record('First-run walkthrough stays within 30% of the screen and completes through its own buttons')

    exact = '  <b>Literal clipboard text</b>\n    keep indentation\n'
    clipboard(exact)
    assert invoke('read_clipboard') == {'type': 'text', 'data': exact}
    js('document.querySelector("[aria-label=\'Enable capture\']").click();')
    wait('return document.querySelectorAll(".clip-card").length', 1)
    assert js('return document.querySelector(".clip-preview pre").textContent') == exact
    js('Array.from(document.querySelectorAll("button")).find(b=>b.textContent.includes("Open workspace")).click();')
    wait('return document.querySelector(".workspace-shell.quick-mode") === null')
    time.sleep(1.2)
    assert js('return document.querySelectorAll(".clip-card").length') == 1
    record('Real text clipboard capture, whitespace preservation, and duplicate suppression')

    js('document.querySelector("[aria-label=\'Pause capture\']").click();')
    clipboard('Must remain private while paused')
    time.sleep(1.3)
    assert js('return document.querySelectorAll(".clip-card").length') == 1
    invoke('write_clipboard', {'payload': {'type': 'text', 'data': exact}})
    copied = clipboard_text()
    assert copied == exact
    record('Pause stops automatic capture; native copy-back preserves exact text')

    image = js('const c=document.createElement("canvas");c.width=1200;c.height=240;const x=c.getContext("2d");x.fillStyle="white";x.fillRect(0,0,c.width,c.height);x.fillStyle="black";x.font="bold 54px sans-serif";x.fillText("SNAPNOTE TEST CLIPBOARD",35,135);return c.toDataURL("image/png");')
    clipboard(base64.b64decode(image.split(',')[1]), image=True)
    payload = invoke('read_clipboard')
    assert payload['type'] == 'image'
    invoke('write_clipboard', {'payload': payload})
    assert invoke('read_clipboard') == payload
    text = invoke('extract_text_from_image', {'base64Data': image})
    assert 'SNAPNOTE' in text.upper() and 'CLIPBOARD' in text.upper(), text
    record('Real image clipboard round-trip and offline OCR')

    click('.button.primary')
    wait('return document.querySelectorAll(".clip-card").length', 2)
    click('.clip-card .clip-preview')
    click('.image-action-grid .button')
    wait('return Boolean(document.querySelector(`[aria-label="Extracted text"]`))')
    fill('[aria-label="Search clips"]', 'SNAPNOTE')
    wait('return document.querySelectorAll(".clip-card").length', 1)
    record('OCR results persist as searchable clip metadata')
    fill('[aria-label="Search clips"]', '')
    click('.clip-card .clip-preview')
    js('Array.from(document.querySelectorAll(".image-action-grid button")).find(b=>b.textContent.includes("Edit image")).click();')
    wait('return Boolean(document.querySelector("canvas"))')
    wait('return Boolean(document.querySelector(".image-tools > button:not([disabled])"))')
    # WebDriver pointer actions exercise actual pointer capture, not synthetic DOM events.
    rect = js('const r=document.querySelector("canvas").getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};')
    before = js('return document.querySelector("canvas").toDataURL();')
    command('actions', {'actions': [{'type': 'pointer', 'id': 'mouse', 'parameters': {'pointerType': 'mouse'}, 'actions': [
        {'type': 'pointerMove', 'duration': 0, 'origin': 'viewport', 'x': int(rect['x'] + 20), 'y': int(rect['y'] + 20)},
        {'type': 'pointerDown', 'button': 0},
        {'type': 'pointerMove', 'duration': 250, 'origin': 'viewport', 'x': int(rect['x'] + 80), 'y': int(rect['y'] + 50)},
        {'type': 'pointerUp', 'button': 0},
    ]}]})
    assert js('return document.querySelector("canvas").toDataURL();') != before
    click('.image-tools > .button')
    wait('return document.querySelectorAll(".clip-card").length', 3)
    record('Image annotation creates a new clip while preserving the original')
    js('Array.from(document.querySelectorAll(".image-action-grid button")).find(b=>b.textContent.includes("Edit image")).click();')
    wait('return Boolean(document.querySelector(".image-tools > button:not([disabled])"))')
    js('Array.from(document.querySelectorAll(".image-tools-bar button")).find(b=>b.textContent.includes("Crop")).click();')
    drag_canvas((.1, .1), (.65, .8))
    js('Array.from(document.querySelectorAll(".image-tools-bar button")).find(b=>b.textContent.includes("Apply crop")).click();')
    assert js('return document.querySelector("canvas").width') < 1200
    click('.image-tools > .button')
    wait('return document.querySelectorAll(".clip-card").length', 4)
    record('Crop uses the selected image region and keeps the original clip')

    main_window = command('window', method='GET')
    invoke('pin_image', {'data': image})
    end = time.monotonic() + 10
    while time.monotonic() < end:
        handles = command('window/handles', method='GET')
        if len(handles) > 1:
            break
        time.sleep(.2)
    assert len(handles) > 1, 'Pinned native window was not created'
    pinned_window = next(handle for handle in handles if handle != main_window)
    command('window', {'handle': pinned_window})
    wait('return Boolean(document.querySelector(".pinned-image img"))')
    hotkey('ctrl+alt+o', '^%o')
    command('window', {'handle': main_window})
    wait('return document.hasFocus()')
    command('window', {'handle': pinned_window})
    command('window', method='DELETE')
    command('window', {'handle': main_window})
    record('Pin creates an image-only native window; show-app shortcut returns focus')


    # Exercise the global capture shortcut and literal insertion in the retained editor.
    literal = '  <script>literal only</script>\n  second line\n'
    clipboard(literal)
    hotkey('ctrl+alt+c', '^%c')
    wait('return Boolean(document.querySelector(".tiptap-editor"))')
    wait('return document.querySelector(".tiptap-editor").textContent.includes("literal only")')
    assert js('return document.querySelector(".tiptap-editor script") === null')
    record('Global capture shortcut inserts literal text into the active rich note')
    js('document.querySelector(".rail-button[aria-label=Clipboard]").click();')
    js('document.querySelector(".rail-button[aria-label=Notes]").click();')
    wait('return Boolean(document.querySelector(".tiptap-editor"))')
    assert js('return document.querySelector(".tiptap-editor").textContent.split("literal only").length - 1') == 1
    record('Switching views does not reinsert an already consumed capture')
    click('.tiptap-editor')
    hotkey('ctrl+End', '^{END}')
    click('[aria-label="Bold"]')
    type_text(' BOLD')
    wait('return document.querySelector(".tiptap-editor").textContent.includes("BOLD")')
    wait('return Boolean(document.querySelector(".tiptap-editor strong"))')
    click('[aria-label="Undo"]')
    wait('return !document.querySelector(".tiptap-editor").textContent.includes("BOLD")')
    click('[aria-label="Redo"]')
    wait('return document.querySelector(".tiptap-editor").textContent.includes("BOLD")')
    record('Retained rich editor supports formatting, undo, and redo')
    clipboard(base64.b64decode(image.split(',')[1]), image=True)
    click('.tiptap-editor')
    hotkey('ctrl+End', '^{END}')
    hotkey('ctrl+v', '^v')
    wait('return Boolean(document.querySelector(".tiptap-editor img"))')
    wait('return document.querySelector(".tiptap-editor img").getAttribute("src").startsWith("data:image/")')
    click('.ocr-button')
    wait('return document.querySelector(".tiptap-editor").textContent.includes("SNAPNOTE")', timeout=20)
    record('Original image paste and inline OCR still work in notes')

    note_text = js('const copy=document.querySelector(".tiptap-editor").cloneNode(true);copy.querySelectorAll(".note-image-actions").forEach(el=>el.remove());return copy.textContent;')
    click('[aria-label="Delete image from note"]')
    wait('return document.querySelector(".tiptap-editor img") === null')
    assert js('return document.querySelector(".tiptap-editor").textContent') == note_text
    click('[aria-label="Undo"]')
    wait('return Boolean(document.querySelector(".tiptap-editor img"))')
    record('Inline image deletion preserves note text and supports undo')

    # Deleting one clip must persist without deleting its independent note copy.
    js('document.querySelector(".rail-button[aria-label=Clipboard]").click();')
    deleted_image = js('return document.querySelector(".clip-card .clip-preview img").src')
    click('.clip-card button[title="Delete image clip"]')
    dismiss_dialog()
    assert js('return document.querySelectorAll(".clip-card").length') == 5
    click('.clip-card button[title="Delete image clip"]')
    accept_dialog()
    wait('return document.querySelectorAll(".clip-card").length', 4)
    wait('return document.body.textContent.includes("Saved on this device")')
    command('refresh', {})
    wait('return Boolean(document.querySelector(".workspace-shell"))')
    assert not js('return Array.from(document.querySelectorAll(".clip-preview img")).some(img=>img.src===arguments[0])', deleted_image)
    js('Array.from(document.querySelectorAll("button")).find(b=>b.textContent.includes("Open workspace")).click();')
    wait('return document.querySelector(".workspace-shell.quick-mode") === null')
    js('document.querySelector(".rail-button[aria-label=Notes]").click();')
    wait('return Boolean(document.querySelector(".tiptap-editor img"))')
    # Restore the deleted test fixture for the remaining backup/import checks.
    clipboard(base64.b64decode(deleted_image.split(',')[1]), image=True)
    js('document.querySelector(".rail-button[aria-label=Clipboard]").click();')
    click('.heading-actions .button.primary')
    wait('return document.querySelectorAll(".clip-card").length', 5)
    js('document.querySelector(".rail-button[aria-label=Notes]").click();')
    wait('return Boolean(document.querySelector(".tiptap-editor"))')
    record('Image clip deletion can be cancelled, survives reload, and keeps note images')

    click('[aria-label="New note"]')
    wait('return document.querySelectorAll(".note-tab").length', 2)
    click('.note-tab.active [title="Rename note"]')
    fill('[aria-label="Note name"]', 'Project brief')
    hotkey('Return', '{ENTER}')
    wait('return document.querySelector(".note-tab.active").textContent.includes("Project brief")')
    click('.tiptap-editor')
    type_text('A clear place for the next idea')
    wait('return document.querySelector(".tiptap-editor").textContent.includes("A clear place for the next idea")')
    click('.tiptap-editor')
    hotkey('ctrl+End', '^{END}')
    click('[aria-label="Heading 1"]')
    wait('return Boolean(document.querySelector(".tiptap-editor h1"))')
    click('.tiptap-editor')
    hotkey('ctrl+End', '^{END}')
    hotkey('Return', '{ENTER}')
    click('[aria-label="Task list"]')
    type_text('Collect the useful details')
    wait('return document.querySelector(".tiptap-editor").textContent.includes("Collect the useful details")')
    wait('return Boolean(document.querySelector(".tiptap-editor [data-type=taskList] input"))')
    click('.tiptap-editor [data-type=taskList] input')
    wait('return document.querySelector(".tiptap-editor [data-type=taskList] input").checked')
    fill('[aria-label="Search notes"]', 'SNAPNOTE')
    wait('return document.querySelectorAll(".note-tab").length', 1)
    click('.note-tab [role="tab"]')
    wait('return document.querySelector(".tiptap-editor").textContent.includes("SNAPNOTE")')
    fill('[aria-label="Search notes"]', 'Project brief')
    wait('return document.querySelectorAll(".note-tab").length', 1)
    click('.note-tab [role="tab"]')
    wait('return document.querySelector(".tiptap-editor").textContent.includes("Collect the useful details")')
    click('[aria-label="Close Project brief"]')
    accept_dialog()
    fill('[aria-label="Search notes"]', '')
    wait('return document.querySelectorAll(".note-tab").length', 1)
    wait('return document.querySelector(".tiptap-editor").textContent.includes("SNAPNOTE")')
    record('Notes can be created, renamed, formatted with headings and tasks, searched and safely closed')


    hotkey('alt+x', '%x')
    wait('return document.querySelector(".workspace-shell").classList.contains("quick-mode")')
    assert js('return window.innerWidth') <= 600
    wait('return document.hasFocus()')
    hotkey('alt+x', '%x')
    wait('return window.__TAURI_INTERNALS__ != null')
    end = time.monotonic() + 5
    while invoke('plugin:window|is_visible', {'label': 'main'}) and time.monotonic() < end:
        time.sleep(.15)
    assert not invoke('plugin:window|is_visible', {'label': 'main'}), 'Second Alt+X must hide quick access'
    hotkey('alt+x', '%x')
    wait('return document.hasFocus()')
    assert invoke('plugin:window|is_visible', {'label': 'main'})
    record('Repeated Alt+X hides and reopens the native quick window')
    js('Array.from(document.querySelectorAll("button")).find(b=>b.textContent.includes("Open workspace")).click();')
    wait('return !document.querySelector(".workspace-shell").classList.contains("quick-mode")')
    record('Alt+X opens the real floating quick-access window and restores workspace size')


    js('document.querySelector("[aria-label=\'New folder\']").click();')
    submit_dialog_prompt('Research')
    wait('return document.querySelector("h1").textContent', 'Research')
    js('document.querySelector(".rail-button[aria-label=Clipboard]").click();')
    fill('[aria-label="Search clips"]', 'literal only')
    wait('return document.querySelectorAll(".clip-card").length', 1)
    click('.clip-preview')
    fill('input[placeholder="work, research, useful"]', 'research, guide')
    click('.detail-heading')
    js('const select=document.querySelector(".detail-pane select"); select.value=Array.from(select.options).find(o=>o.textContent==="Research").value; select.dispatchEvent(new Event("change",{bubbles:true}));')
    click('.detail-pane .check-label input')
    fill('[aria-label="Clip text"]', 'Hello {{name}}, your workspace is ready.')
    click('.detail-pane .button.primary')
    submit_dialog_prompt('Alex')
    wait('return document.body.textContent.includes("Copied. Paste it into any app.")')
    wait_clipboard('Hello Alex, your workspace is ready.')
    assert js('return document.querySelector(".detail-text").value') == 'Hello {{name}}, your workspace is ready.'
    record('Folder assignment, tags, and reusable template substitution')
    fill('[aria-label="Search clips"]', 'guide')
    wait('return document.querySelectorAll(".clip-card").length', 1)
    click('[aria-label="Add favorite"]')
    click('[aria-label="Close details"]')
    fill('[aria-label="Search clips"]', '')
    wait('return document.querySelectorAll(".clip-card").length', 5)
    js('Array.from(document.querySelectorAll(".clip-card")).filter(c=>c.querySelector("pre")).forEach(c=>c.querySelector("input[type=checkbox]").click());')
    wait('return document.querySelector(".selection-bar strong").textContent', '2 selected')
    expected_combined = js('return Array.from(document.querySelectorAll(".clip-preview pre")).map(p=>p.textContent).join("\\n\\n");')
    js('Array.from(document.querySelectorAll(".selection-bar button")).find(b=>b.textContent.includes("Copy text together")).click();')
    wait('return document.body.textContent.includes("Copied. Paste it into any app.")')
    wait_clipboard(expected_combined)
    js('Array.from(document.querySelectorAll(".selection-bar button")).find(b=>b.textContent.includes("Group in session")).click();')
    submit_dialog_prompt('Research session')
    wait('return document.querySelector("h1").textContent', 'Research session')
    wait('return document.querySelectorAll(".clip-card").length', 2)
    record('Multi-item copying and grouping selected content in a session')
    js('document.querySelector(".rail-button[aria-label=Clipboard]").click();')
    wait('return document.body.textContent.includes("Saved on this device")')

    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    (ARTIFACTS / 'native-workspace.png').write_bytes(base64.b64decode(command('screenshot', method='GET')))
    click('[aria-label="Toggle theme"]')
    assert js('return document.documentElement.classList.contains("dark")')
    wait('return document.body.textContent.includes("Saved on this device")')
    (ARTIFACTS / 'native-workspace-dark.png').write_bytes(base64.b64decode(command('screenshot', method='GET')))
    record('Light and dark native workspace screenshots captured')

    js('Array.from(document.querySelectorAll(".sidebar .nav-item")).find(b=>b.textContent.includes("Settings")).click();')
    about = js('return document.querySelector(arguments[0]).textContent', '[aria-label="About SnapNote"]')
    assert 'Waqar Ahmed' in about
    assert json.loads((ROOT / 'package.json').read_text())['version'] in about
    record('Settings identifies the developer and application version')
    fill('input[placeholder="At least 10 characters"]', 'native test password 12345')
    fill('input[placeholder="Repeat the workspace password"]', 'native test password 12345')
    js('Array.from(document.querySelectorAll(".modal button")).find(b=>b.textContent.includes("Enable workspace encryption")).click();')
    accept_dialog()
    wait('return document.body.textContent.includes("Your local workspace is now password encrypted.")', timeout=25)
    fill('input[placeholder*="10+ characters"]', 'backup test password 12345')
    js('Array.from(document.querySelectorAll(".modal button")).find(b=>b.textContent.includes("Export backup")).click();')
    wait('return document.body.textContent.includes("Backup saved:")', timeout=20)
    backup_path = Path(js('return (document.querySelector(".dialog-notice") || document.querySelector(".notice-banner span")).textContent').removeprefix('Backup saved: '))
    assert backup_path.exists()
    assert json.loads(backup_path.read_text())['format'] == 'snapnote-encrypted-v1'
    record('Live workspace encryption and encrypted native backup export')
    invoke('pin_image', {'data': image})
    wait_window_count(2)
    wait('return document.body.textContent.includes("Saved on this device")')
    js('Array.from(document.querySelectorAll(".modal button")).find(b=>b.textContent.includes("Lock workspace now")).click();')
    wait('return Boolean(document.querySelector(".unlock-input"))')
    wait_window_count(1, timeout=5)
    clipboard('PRIVATE WHILE LOCKED')
    hotkey('ctrl+alt+c', '^%c')
    time.sleep(.5)
    assert js('return Boolean(document.querySelector(".unlock-input"))')
    fill('[aria-label="Workspace password"]', 'native test password 12345')
    click('button[type="submit"]')
    wait('return Boolean(document.querySelector(".workspace-shell"))')
    assert 'PRIVATE WHILE LOCKED' not in js('return document.body.textContent')
    record('Manual lock closes private image pins and ignores capture shortcuts until unlock')
    wait('return document.body.textContent.includes("Saved on this device")')
    end_session()
    new_session()
    assert js('return Boolean(document.querySelector(".unlock-input"))')
    fill('[aria-label="Workspace password"]', 'wrong password')
    click('button[type="submit"]')
    wait('return document.body.textContent.includes("Could not unlock")')
    fill('[aria-label="Workspace password"]', 'native test password 12345')
    click('button[type="submit"]')
    wait('return Boolean(document.querySelector(".workspace-shell"))')
    assert js('return document.querySelectorAll(".clip-card").length') >= 3
    assert js('return document.documentElement.classList.contains("dark")')
    record('Native relaunch stays locked; wrong password fails; correct password restores clips and theme')
    js('Array.from(document.querySelectorAll("button")).find(b=>b.textContent.includes("Open workspace")).click();')
    wait('return document.querySelector(".workspace-shell.quick-mode") === null')
    js('document.querySelector(".rail-button[aria-label=Notes]").click();')
    wait('return Boolean(document.querySelector(".tiptap-editor"))')
    content = js('return document.querySelector(".tiptap-editor").textContent')
    assert all(value in content for value in ['literal only', 'BOLD', 'SNAPNOTE'])
    assert js('return document.querySelector(".tiptap-editor img").getAttribute("src").startsWith("data:image/")')
    js('document.querySelector(".rail-button[aria-label=Clipboard]").click();')
    record('Rich note text, formatting and embedded images survive encrypted desktop relaunch')
    js('Array.from(document.querySelectorAll(".sidebar .nav-item")).find(b=>b.textContent.includes("Settings")).click();')
    js('Array.from(document.querySelectorAll(".modal button")).find(b=>b.textContent.includes("Clear recent history")).click();')
    accept_dialog()
    click('[aria-label="Close dialog"]')
    wait('return document.querySelectorAll(".clip-card").length', 2)
    record('Clear history preserves favorites, snippets, grouped clips, and notes')
    js('Array.from(document.querySelectorAll(".sidebar .nav-item")).find(b=>b.textContent.includes("Settings")).click();')
    fill('input[placeholder*="10+ characters"]', 'backup test password 12345')
    file_input = command('element', {'using': 'css selector', 'value': 'input[type=file]'})['element-6066-11e4-a52e-4f735466cecf']
    command(f'element/{file_input}/value', {'text': str(backup_path)})
    wait('return document.body.textContent.includes("Backup merged. Existing notes were preserved.")', timeout=20)
    click('[aria-label="Close dialog"]')
    wait('return document.querySelectorAll(".clip-card").length', 5)
    record('Encrypted import restores cleared clips without duplicating organized content')

    invalid_backup = PROFILE / 'invalid-backup.json'
    invalid_backup.write_text('{ not valid JSON')
    js('Array.from(document.querySelectorAll(".sidebar .nav-item")).find(b=>b.textContent.includes("Settings")).click();')
    file_input = command('element', {'using': 'css selector', 'value': 'input[type=file]'})['element-6066-11e4-a52e-4f735466cecf']
    command(f'element/{file_input}/value', {'text': str(invalid_backup)})
    wait('return document.body.textContent.includes("This file is not valid JSON.")')
    click('[aria-label="Close dialog"]')
    assert js('return document.querySelectorAll(".clip-card").length') == 5
    click('[aria-label="Dismiss error"]')
    record('Malformed backup reports a recoverable error and preserves the current workspace')

    # ── 1.8 features ──────────────────────────────────────────────────
    js('document.querySelector(".rail-button[aria-label=Clipboard]").click();')
    def capture_text(text):
        count = js('return document.querySelectorAll(".clip-card").length')
        clipboard(text)
        click('.heading-actions .button.primary')
        wait('return document.querySelectorAll(".clip-card").length', count + 1)

    code = 'function add(a, b) {\n  return a + b;\n}'
    capture_text(code)
    wait('return Boolean(document.querySelector(".clip-card pre.hljs .hljs-keyword"))')
    record('Code clips are syntax highlighted')

    capture_text('keyboard choice alpha')
    capture_text('keyboard choice beta')
    hotkey('alt+x', '%x')
    wait('return document.querySelector(".workspace-shell").classList.contains("quick-mode")')
    fill('[aria-label="Search clips"]', 'keyboard choice')
    wait('return document.querySelector(".clip-card.cursor .clip-preview").textContent', 'keyboard choice beta')
    assert js('return document.querySelectorAll(".clip-card .clip-number").length') == 2
    hotkey('Down', '{DOWN}')
    wait('return document.querySelector(".clip-card.cursor .clip-preview").textContent', 'keyboard choice alpha')
    hotkey('shift+Return', '+{ENTER}')
    wait_clipboard('keyboard choice alpha')
    record('Quick access is keyboard driven: highlighted match, arrows, numbered clips, Shift+Enter copies')

    start_target()
    try:
        # Hide SnapNote, work in the other app, then summon quick access there.
        hotkey('Escape', '{ESC}')
        hotkey('Escape', '{ESC}')
        focus_target()
        type_text('Start: ')
        wait_target('Start: ')
        hotkey('alt+x', '%x')
        wait('return document.querySelector(".workspace-shell").classList.contains("quick-mode")')
        time.sleep(.4)
        fill('[aria-label="Search clips"]', 'choice alpha')
        hotkey('Return', '{ENTER}')
        wait_target('Start: keyboard choice alpha')
        record('Enter in quick access pastes the clip into the app that was in use')

        clipboard('plain text pasted with Ctrl+Alt+V')
        focus_target()
        hold_chord('ctrl+alt+v', [0x11, 0x12, 0x56])
        wait_target('plain text pasted with Ctrl+Alt+V')
        record('Ctrl+Alt+V pastes the clipboard as plain text into the current app')

        show = lambda: hotkey('ctrl+alt+o', '^%o')
        show()
        time.sleep(.6)
        if js('return document.querySelector(".workspace-shell").classList.contains("quick-mode")'):
            js('Array.from(document.querySelectorAll("button")).find(b=>b.textContent.includes("Open workspace")).click();')
        fill('[aria-label="Search clips"]', '')
        wait('return document.querySelectorAll(".clip-card").length > 1')
        time.sleep(.4)
        capture_text('Kind regards, the SnapNote tester')
        click('.clip-card .clip-preview')
        click('.detail-pane .check-label input')
        fill('[placeholder="e.g. sig"]', 'sig')
        click('[aria-label="Close details"]')
        wait('return Array.from(document.querySelectorAll(".clip-card .abbr")).some(e=>e.textContent==="sig")')
        clipboard('kept on the clipboard')
        focus_target()
        type_text(' sig')
        wait_target(' sig')
        hold_chord('ctrl+alt+e', [0x11, 0x12, 0x45])
        wait_target(' Kind regards, the SnapNote tester')
        wait_clipboard('kept on the clipboard')
        record('Ctrl+Alt+E expands a snippet abbreviation in another app and restores the clipboard')
    finally:
        stop_target()
    show()
    time.sleep(.6)

    js('document.querySelector(".rail-button[aria-label=Notes]").click();')
    wait('return Boolean(document.querySelector(".tiptap-editor"))')
    click('[aria-label="Export as Markdown"]')
    wait('return Array.from(document.querySelectorAll(".notice-banner span")).some(e=>e.textContent.startsWith("Note exported: "))')
    exported = Path(js('return Array.from(document.querySelectorAll(".notice-banner span")).find(e=>e.textContent.startsWith("Note exported: ")).textContent.slice(15)'))
    markdown = exported.read_text()
    assert markdown.startswith('# ') and exported.suffix == '.md', markdown[:200]
    record('Notes export to Markdown files')

    js('Array.from(document.querySelectorAll(".sidebar .nav-item")).find(b=>b.textContent.includes("Settings")).click();')
    wait('return Array.from(document.querySelectorAll("[aria-label=\'OCR languages\'] label")).some(l=>l.textContent.includes("English"))')
    print('OCR languages:', ', '.join(invoke('ocr_languages')), flush=True)
    record('Settings lists the installed OCR languages by name')

    # The English label comes from settings; the catalog arrives a moment later.
    wait('return !!document.querySelector("[aria-label=\'Download Persian\']")', timeout=30)
    click('[aria-label="Download Persian"]')
    wait('return Array.from(document.querySelectorAll("[aria-label=\'OCR languages\'] label")).some(l=>l.textContent.includes("Persian") && l.querySelector("input").checked)', timeout=120)
    js('document.querySelector("[aria-label=\'Downloadable OCR languages\']").scrollIntoView({block:"center"});')
    (ARTIFACTS / 'native-ocr-languages.png').write_bytes(base64.b64decode(command('screenshot', method='GET')))
    persian = next(l for l in invoke('ocr_catalog') if l['code'] == 'fas')
    assert persian['installed'] and persian['removable'], persian
    assert 'fas' in invoke('ocr_languages')
    click('[aria-label="Remove Persian"]')
    wait('return !document.querySelector("[aria-label=\'Remove Persian\']") && !!document.querySelector("[aria-label=\'Download Persian\']")')
    assert 'fas' not in invoke('ocr_languages')
    record('OCR languages download, verify, and remove from Settings')

    try:
        import cryptography  # noqa: F401  (the test peer needs AES-GCM)
    except ImportError:
        print('SKIP: LAN sync check needs the Python cryptography package', flush=True)
    else:
        secret = 'sync passphrase 12345'
        fill('[aria-label="Sync passphrase"]', secret)
        click('[aria-label="Allow sync with this device"]')
        wait('return document.querySelector("[aria-label=\'Sync between your devices\']").textContent.includes("On the other device, enter")')
        now = int(time.time() * 1000)
        peer = {'version': 2, 'activeNoteId': 'peer-note', 'folders': [], 'sessions': [], 'removed': {},
                'settings': {'capture': False, 'historyLimit': 200, 'theme': 'light'},
                'notes': [{'id': 'peer-note', 'title': 'Note from the other device', 'content': '<p>Hello</p>', 'updatedAt': now}],
                'clips': [{'id': str(uuid.uuid4()), 'type': 'text', 'data': 'Sent from another device', 'title': 'Sent from another device',
                           'tags': ['synced'], 'favorite': False, 'createdAt': now, 'updatedAt': now, 'folderId': '',
                           'sessionId': '', 'ocr': '', 'snippet': False}]}
        refused = open_from_sync(sync_exchange(seal_for_sync(peer, 'a different passphrase')), secret)
        assert 'passphrase' in refused.get('error', ''), refused
        merged = open_from_sync(sync_exchange(seal_for_sync(peer, secret)), secret)
        texts = [c['data'] for c in merged['clips']]
        assert 'Sent from another device' in texts and 'keyboard choice alpha' in texts, texts
        assert any(n['title'] == 'Note from the other device' for n in merged['notes'])
        click('[aria-label="Close dialog"]')
        js('document.querySelector(".rail-button[aria-label=Clipboard]").click();')
        wait('return Array.from(document.querySelectorAll(".clip-card .clip-preview")).some(e=>e.textContent.includes("Sent from another device"))')
        record('LAN sync merges an encrypted workspace from another device both ways and rejects a wrong passphrase')
    if js('return Boolean(document.querySelector(".modal"))'):
        click('[aria-label="Close dialog"]')

    if os.environ.get('SNAPNOTE_PRODUCT_SHOTS') == '1':
        # Deliberate demonstration data, created through the real clipboard/UI in
        # this isolated test profile only. Never substitute a drawn app mockup.
        js('document.querySelector(".rail-button[aria-label=Clipboard]").click();')
        fill('[aria-label="Search clips"]', '')
        remaining = js('return document.querySelectorAll(".clip-card").length')
        while remaining:
            click('.clip-card .clip-preview')
            js('Array.from(document.querySelectorAll(".detail-pane button")).find(b=>b.textContent.includes("Delete clip")).click();')
            accept_dialog()
            remaining -= 1
            wait('return document.querySelectorAll(".clip-card").length', remaining)
        if js('return document.documentElement.classList.contains("dark")'):
            click('[aria-label="Toggle theme"]')

        def product_clip(data, title, tags, favorite=False, snippet=False):
            count = js('return document.querySelectorAll(".clip-card").length')
            clipboard(base64.b64decode(data.split(',')[1]) if data.startswith('data:image/') else data,
                      image=data.startswith('data:image/'))
            click('.heading-actions .button.primary')
            wait('return document.querySelectorAll(".clip-card").length', count + 1)
            if favorite:
                click('.clip-card [aria-label="Add favorite"]')
            click('.clip-card .clip-preview')
            fill('.detail-pane .field-label input', title)
            fill('input[placeholder="work, research, useful"]', tags)
            click('.detail-heading')
            if snippet:
                click('.detail-pane .check-label input')
            click('[aria-label="Close details"]')

        product_clip('A few things worth keeping\n\nCollect references for the new project.\nKeep useful details close.\nMake room for the next idea.',
                     'A few things worth keeping', 'ideas, this week', favorite=True)
        product_clip('https://v2.tauri.app/start/\n\nA useful reference for the next build.',
                     'A reference for later', 'development, reference')
        product_clip('Hi {{name}},\n\nHere are the notes from our {{project}} review.\nLet me know what you think.\n\nThanks!',
                     'A thoughtful follow-up', 'writing, reusable', snippet=True)
        palette = js('''const c=document.createElement("canvas");c.width=960;c.height=520;
            const x=c.getContext("2d");x.fillStyle="#f4f0e6";x.fillRect(0,0,960,520);
            x.fillStyle="#23261c";x.font="500 28px sans-serif";x.fillText("A little direction",52,72);
            const colors=["#4f6b3a","#9dbb7a","#d99a2b","#b5583c","#ebe5d6"];
            colors.forEach((color,i)=>{x.fillStyle=color;x.fillRect(52+i*173,120,156,245);
              x.fillStyle="#5f6352";x.font="18px monospace";x.fillText(color,55+i*173,410);});
            return c.toDataURL("image/png");''')
        product_clip(palette, 'Palette exploration', 'design, inspiration', favorite=True)
        product_clip('function keepWhatMatters(clips) {\n  return clips.filter(clip => clip.favorite);\n}\n\n// Small tools. A clearer workspace.',
                     'Keep what matters', 'code, useful')
        agenda = js('''const c=document.createElement("canvas");c.width=960;c.height=520;
            const x=c.getContext("2d");x.fillStyle="#fffdf6";x.fillRect(0,0,960,520);
            x.fillStyle="#cbbf9d";for(let y=135;y<500;y+=55){x.fillRect(52,y,856,1);}
            x.fillStyle="#303c50";x.font="500 30px sans-serif";x.fillText("MONDAY / PROJECT NOTES",60,84);
            x.font="25px sans-serif";["01   Gather the useful bits.","02   Give them a place.","03   Come back with a clear mind."].forEach((s,i)=>x.fillText(s,62,190+i*110));
            return c.toDataURL("image/png");''')
        product_clip(agenda, 'From the project notebook', 'research, notes')
        # Remove the capture status notice without changing any product state.
        time.sleep(5.2)
        wait('return document.body.textContent.includes("Saved on this device")')
        (ARTIFACTS / 'product-workspace-light.png').write_bytes(base64.b64decode(command('screenshot', method='GET')))
        click('[aria-label="Toggle theme"]')
        wait('return document.body.textContent.includes("Saved on this device")')
        time.sleep(.3)
        (ARTIFACTS / 'product-workspace-dark.png').write_bytes(base64.b64decode(command('screenshot', method='GET')))
        hotkey('alt+x', '%x')
        wait('return document.querySelector(".workspace-shell").classList.contains("quick-mode")')
        time.sleep(.3)
        (ARTIFACTS / 'product-quick-access.png').write_bytes(base64.b64decode(command('screenshot', method='GET')))
        js('Array.from(document.querySelectorAll("button")).find(b=>b.textContent.includes("Open workspace")).click();')
        wait('return !document.querySelector(".workspace-shell").classList.contains("quick-mode")')
        print('Captured real desktop product screenshots with illustrative clipboard data.', flush=True)

    (ARTIFACTS / 'native-smoke-results.json').write_text(json.dumps({'platform': 'Windows / WebView2' if WINDOWS else 'Linux / WebKitGTK', 'profile': str(PROFILE), 'passed': RESULTS}, indent=2) + '\n')
    print(f'Artifacts: {ARTIFACTS}', flush=True)
except Exception:
    if WINDOWS:
        try:
            ARTIFACTS.mkdir(parents=True, exist_ok=True)
            target = "'" + str(ARTIFACTS / 'windows-startup.png').replace("'", "''") + "'"
            powershell('Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; '
                       '$r=[Windows.Forms.Screen]::PrimaryScreen.Bounds; $b=[Drawing.Bitmap]::new($r.Width,$r.Height); '
                       '$g=[Drawing.Graphics]::FromImage($b); $g.CopyFromScreen($r.Location,[Drawing.Point]::Empty,$r.Size); '
                       '$b.Save(' + target + ',[Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $b.Dispose();')
            processes = powershell('Get-Process snapnote,msedgewebview2,msedgedriver -ErrorAction SilentlyContinue | Format-List Name,Id,Responding,MainWindowTitle,Path | Out-String; exit 0')
            (ARTIFACTS / 'windows-processes.txt').write_bytes(processes)
            commands = powershell('Get-CimInstance Win32_Process | Where-Object { $_.Name -in @("snapnote.exe","msedgewebview2.exe","msedgedriver.exe") } | Format-List Name,ProcessId,CommandLine | Out-String; Get-NetTCPConnection -State Listen | Where-Object LocalPort -eq 9222 | Out-String; exit 0')
            (ARTIFACTS / 'windows-command-lines.txt').write_bytes(commands)
        except Exception as diagnostic_error:
            print(f'Windows diagnostics unavailable: {diagnostic_error}', flush=True)
    try:
        ARTIFACTS.mkdir(parents=True, exist_ok=True)
        (ARTIFACTS / 'native-failure.png').write_bytes(base64.b64decode(command('screenshot', method='GET')))
        print(js('return document.body.innerText'), flush=True)
    except Exception:
        pass
    raise
finally:
    try:
        end_session()
    except Exception:
        pass
    if driver.poll() is None:
        if WINDOWS:
            subprocess.run(['taskkill', '/PID', str(driver.pid), '/T', '/F'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        else:
            os.killpg(driver.pid, signal.SIGTERM)
    try:
        driver.wait(timeout=5)
    except subprocess.TimeoutExpired:
        driver.kill()
    log.close()
    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(PROFILE / 'driver.log', ARTIFACTS / 'native-driver.log')
    if (PROFILE / 'app.log').exists():
        shutil.copyfile(PROFILE / 'app.log', ARTIFACTS / 'native-app.log')
    print(f'Isolated native test profile and driver log: {PROFILE}', flush=True)
