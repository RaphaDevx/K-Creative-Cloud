"""Real GUI input + authenticated MCP commands; no simulated editor UI."""
import csv
import io
import json
import os
from pathlib import Path
import socket
import subprocess
import tempfile
import time
import uuid
from PIL import ImageGrab

ROOT = Path(__file__).resolve().parents[1]
BINARY = ROOT / 'target/debug/3d-editor'
OUTPUT = ROOT / 'artifacts/gui-collaboration' / ('run-' + uuid.uuid4().hex[:10])
OUTPUT.mkdir(parents=True)
runtime = tempfile.TemporaryDirectory(prefix='editor3d-gui-runtime-')
env = {**os.environ, 'XDG_RUNTIME_DIR': runtime.name, 'LIBGL_ALWAYS_SOFTWARE': '1'}
process = None
log = None


def x(*args):
    result = subprocess.run(['xdotool', *map(str, args)], env=env, check=True, capture_output=True, text=True)
    time.sleep(.18)
    return result.stdout.strip()


def capture(name):
    path = OUTPUT / (name + '.png')
    ImageGrab.grab(xdisplay=env['DISPLAY']).save(path)
    return path


def click_text(word, name='ocr', first=False):
    path = capture(name)
    data = subprocess.check_output(['tesseract', str(path), 'stdout', '--psm', '11', 'tsv'], stderr=subprocess.DEVNULL, text=True)
    matches = [r for r in csv.DictReader(io.StringIO(data), delimiter='\t') if word.casefold() in r['text'].casefold()]
    if first and matches:
        matches = [min(matches, key=lambda r: int(r['top']))]
    assert len(matches) == 1, (word, [(r['text'], r['left'], r['top']) for r in matches])
    row = matches[0]
    x('mousemove', int(row['left'])+int(row['width'])//2, int(row['top'])+int(row['height'])//2, 'click', 1)


def request(connection, operation):
    address = connection['address'].rsplit(':', 1)
    with socket.create_connection((address[0], int(address[1])), timeout=8) as stream:
        stream.sendall((json.dumps({'token': connection['token'], 'operation': operation})+'\n').encode())
        return json.loads(stream.makefile('rb').readline())


def inspect(connection):
    result = request(connection, {'method': 'inspect'})
    assert result['ok'], result
    return result


def wait_revision(connection, expected):
    deadline = time.monotonic() + 5
    state = inspect(connection)
    while state['revision'] != expected and time.monotonic() < deadline:
        time.sleep(.05)
        state = inspect(connection)
    assert state['revision'] == expected, state
    return state


def save_revision(scene, expected):
    x('key', 'ctrl+s')
    deadline = time.monotonic() + 5
    document = json.loads(scene.read_text())
    while document['revision'] != expected and time.monotonic() < deadline:
        time.sleep(.05)
        document = json.loads(scene.read_text())
    assert document['revision'] == expected, document['revision']
    return document


def apply(connection, state, label, commands):
    return request(connection, {'method': 'apply', 'scene_id': state['scene_id'], 'session_id': state['session_id'], 'group': {
        'expected_revision': state['revision'], 'actor': 'untrusted-actor', 'task_path': ['GUI live test'], 'label': label, 'commands': commands}})


try:
    scene = OUTPUT / 'live.scene3d'
    group = OUTPUT / 'fixture.json'
    subprocess.run([BINARY, 'new', scene], env=env, check=True)
    group.write_text(json.dumps({'expected_revision': 0, 'actor': 'fixture', 'task_path': ['Fixture'], 'label': 'Zwei Würfel', 'commands': [
        {'action': 'add', 'primitive': 'cube'}, {'action': 'add', 'primitive': 'plane'}]}))
    subprocess.run([BINARY, 'apply', scene, group, scene], env=env, check=True)
    existing = set(Path(tempfile.gettempdir()).glob('editor3d-*/connection.json'))
    log = (OUTPUT/'editor.log').open('w')
    process = subprocess.Popen([BINARY, '--scene', scene], env=env, stdout=log, stderr=log)
    window = None
    for _ in range(100):
        assert process.poll() is None, (OUTPUT/'editor.log').read_text()
        result = subprocess.run(['xdotool', 'search', '--onlyvisible', '--pid', str(process.pid)], env=env, capture_output=True, text=True)
        if result.returncode == 0:
            window = result.stdout.splitlines()[-1]
            break
        time.sleep(.1)
    assert window
    x('windowsize', window, 1440, 900)
    x('windowfocus', '--sync', window)
    time.sleep(1)
    descriptors = set(Path(tempfile.gettempdir()).glob('editor3d-*/connection.json')) - existing
    assert len(descriptors) == 1
    descriptor = descriptors.pop()
    connection = json.loads(descriptor.read_text())
    state = inspect(connection)
    assert state['revision'] == 1 and state['session_id'] is None
    capture('initial')
    # Select the first object so the incoming AI update visibly changes it.
    x('mousemove', 90, 184, 'click', 1)
    # Open the actual external-agent menu and release an editor session.
    click_text('Externe', 'external-menu-before')
    click_text('freigeben', 'external-menu-open')
    state = inspect(connection)
    assert state['session_id'] and not state['paused'], state
    first, second = [o['id'] for o in state['scene']['objects']]
    original_second_name = state['scene']['objects'][1]['name']
    first_ai = apply(connection, state, 'KI macht den Würfel blau', [{'action':'color','id':first,'color':[.15,.35,.9]}])
    assert first_ai['ok'], first_ai
    time.sleep(.3)
    capture('live-ai-blue')
    state = inspect(connection)
    assert state['revision'] == 2
    # Inspecting logs must not count as taking over the model.
    click_text('blau', 'open-first-ai-step', first=True)
    state = inspect(connection)
    assert not state['paused'], state
    capture('commands-visible')
    # User edits the inspector draft: auto-pause occurs before Apply.
    x('mousemove', 1260, 118, 'click', 1, 'key', 'ctrl+a')
    x('type', '--clearmodifiers', 'Nutzername')
    state = inspect(connection)
    assert state['paused'] and state['revision'] == 2, state
    blocked = apply(connection, state, 'Darf nicht laufen', [{'action':'rename','id':second,'name':'Verboten'}])
    assert blocked['code'] == 'paused', blocked
    capture('edited-inspector-draft')
    x('mousemove', 1280, 491, 'click', 1)
    capture('after-inspector-apply')
    wait_revision(connection, 3)
    document = save_revision(scene, 3)
    assert document['revision'] == 3 and document['scene']['objects'][0]['name'] == 'Nutzername', document['revision']
    capture('user-intervention')
    click_text('Fortsetzen', 'before-resume')
    assert not inspect(connection)['paused']
    stale = apply(connection, state, 'Veralteter KI-Schritt', [{'action':'rename','id':second,'name':'Alt'}])
    assert stale['code'] == 'conflict', stale
    state = inspect(connection)
    assert apply(connection, state, 'KI benennt zweites Objekt', [{'action':'rename','id':second,'name':'KI zweiter Würfel'}])['ok']
    time.sleep(.25)
    # Newest history row remains at the top regardless of expanded older rows.
    click_text('zweites', 'open-second-ai-step', first=True)
    capture('ai-history-open')
    click_text('Diesen', 'selective-revert-button')
    wait_revision(connection, 5)
    document = save_revision(scene, 5)
    assert document['revision'] == 5, document['revision']
    objects = {o['id']:o for o in document['scene']['objects']}
    assert objects[first]['name'] == 'Nutzername'
    assert all(abs(a-b) < 1e-6 for a,b in zip(objects[first]['color'], [.15,.35,.9]))
    assert objects[second]['name'] == original_second_name
    assert document['history'][-1]['kind'] == 'revert'
    assert document['history'][1]['actor'] == document['history'][3]['actor'] == 'ai:external'
    capture('selective-revert')
    click_text('Stoppen', 'before-stop')
    assert inspect(connection)['session_id'] is None
    rejected = apply(connection, state, 'Nach Stop verboten', [{'action':'add','primitive':'sphere'}])
    assert rejected['code'] == 'stopped'
    x('windowsize', window, 960, 640)
    capture('compact')
    assert 'panicked at' not in (OUTPUT/'editor.log').read_text()
    result = {'ok': True, 'revision': 5, 'live_scene_updates': True, 'history_navigation_keeps_ai_running': True,
              'draft_auto_pauses': True, 'stale_edit_rejected': True, 'selective_revert_preserves_user_edits': True,
              'stopped_session_revoked': True, 'artifacts': str(OUTPUT)}
    (OUTPUT/'result.json').write_text(json.dumps(result, indent=2))
    print(json.dumps(result))
finally:
    if process is not None and process.poll() is None:
        process.terminate()
        process.wait(timeout=5)
    if log is not None:
        log.close()
    runtime.cleanup()
