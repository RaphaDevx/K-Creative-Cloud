"""Real local Ollama provider smoke. Requires explicitly installed qwen2.5:3b."""
import json
import os
from pathlib import Path
import socket
import subprocess
import tempfile
import time
import uuid
from PIL import ImageGrab
ROOT=Path(__file__).resolve().parents[1]
BINARY=ROOT/'target/debug/3d-editor'
OUTPUT=ROOT/'artifacts/gui-local-ai'/('run-'+uuid.uuid4().hex[:10])
OUTPUT.mkdir(parents=True)
env={**os.environ,'LIBGL_ALWAYS_SOFTWARE':'1'}
process=None
log=None

def x(*args):
    subprocess.run(['xdotool',*map(str,args)],env=env,check=True,capture_output=True)
    time.sleep(.25)

def inspect(connection):
    host,port=connection['address'].rsplit(':',1)
    with socket.create_connection((host,int(port)),timeout=8) as stream:
        stream.sendall((json.dumps({'token':connection['token'],'operation':{'method':'inspect'}})+'\n').encode())
        return json.loads(stream.makefile('rb').readline())

try:
    scene=OUTPUT/'ollama.scene3d'
    batch=OUTPUT/'fixture.json'
    subprocess.run([BINARY,'new',scene],env=env,check=True)
    batch.write_text(json.dumps({'expected_revision':0,'actor':'fixture','task_path':['Test'],'label':'Würfel','commands':[{'action':'add','primitive':'cube'}]}))
    subprocess.run([BINARY,'apply',scene,batch,scene],env=env,check=True)
    existing=set(Path(tempfile.gettempdir()).glob('editor3d-*/connection.json'))
    log=(OUTPUT/'editor.log').open('w')
    process=subprocess.Popen([BINARY,'--scene',scene],env=env,stdout=log,stderr=log)
    window=None
    for _ in range(100):
        assert process.poll() is None,(OUTPUT/'editor.log').read_text()
        found=subprocess.run(['xdotool','search','--onlyvisible','--pid',str(process.pid)],env=env,capture_output=True,text=True)
        if found.returncode==0:
            window=found.stdout.splitlines()[-1];break
        time.sleep(.1)
    assert window
    x('windowsize',window,1440,900);x('windowfocus','--sync',window)
    time.sleep(1)
    descriptor=(set(Path(tempfile.gettempdir()).glob('editor3d-*/connection.json'))-existing).pop()
    connection=json.loads(descriptor.read_text())
    x('mousemove',15,773,'click',1)
    x('mousemove',450,805,'click',1)
    x('type','--clearmodifiers','Add exactly one sphere to the scene using the available tools. Call inspect first, then add_primitive with primitive=sphere exactly once. Do not change any existing object. Then stop.')
    x('mousemove',1360,805,'click',1)
    x('mousemove',1000,200)
    time.sleep(.5)
    state=inspect(connection)
    assert state['session_id'],state
    deadline=time.monotonic()+240
    last=0
    while time.monotonic()<deadline:
        state=inspect(connection)
        if state['revision']>=2 and state['session_id'] is None:break
        if state['session_id'] is None:break
        if time.monotonic()-last>20:
            print(json.dumps({'waiting_for_ollama':True,'revision':state['revision'],'paused':state['paused']}),flush=True);last=time.monotonic()
        time.sleep(.5)
    ImageGrab.grab(xdisplay=env['DISPLAY']).save(OUTPUT/'ollama-result.png')
    assert state['revision']==2 and len(state['scene']['objects'])==2,state
    # Saving is a real user action in the open window.
    x('key','ctrl+s')
    document=json.loads(scene.read_text())
    entry=document['history'][-1]
    assert entry['actor']=='ai:ollama' and entry['commands']==[{'action':'add','primitive':'sphere'}],entry
    result={'ok':True,'real_ollama_provider':True,'model':'qwen2.5:3b','revision':2,'actor':entry['actor'],'command':entry['commands'][0],'artifacts':str(OUTPUT)}
    (OUTPUT/'result.json').write_text(json.dumps(result,indent=2))
    print(json.dumps(result),flush=True)
finally:
    if process is not None and process.poll() is None:
        # Graceful GUI close ensures the editor stops its agent process group.
        subprocess.run(['xdotool','key','alt+F4'],env=env,capture_output=True)
        try:process.wait(timeout=5)
        except subprocess.TimeoutExpired:process.terminate();process.wait(timeout=5)
    if log is not None:log.close()
