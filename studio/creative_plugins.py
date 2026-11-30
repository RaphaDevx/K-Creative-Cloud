"""Native VST3/AU processing in a disposable worker process, never the HTTP process."""
import asyncio
import importlib.util
import json
import math
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import uuid
from fastapi import APIRouter, HTTPException

router = APIRouter(prefix='/api/creative/plugins')
_limit = asyncio.Semaphore(1)

def roots():
    values = [Path.home()/'.vst3', Path('/usr/lib/vst3'), Path('/usr/local/lib/vst3')]
    if sys.platform == 'darwin': values = [Path.home()/'Library/Audio/Plug-Ins/VST3',Path('/Library/Audio/Plug-Ins/VST3'),Path.home()/'Library/Audio/Plug-Ins/Components',Path('/Library/Audio/Plug-Ins/Components')]
    if sys.platform == 'win32': values = [Path(os.environ.get('COMMONPROGRAMFILES', r'C:\Program Files\Common Files'))/'VST3', Path.home()/'AppData/Local/Programs/Common/VST3']
    return values + [Path(p).expanduser() for p in os.environ.get('K_CREATIVE_PLUGIN_PATHS','').split(os.pathsep) if p]

def discover():
    result = {}; suffixes = {'.vst3'} | ({'.component'} if sys.platform == 'darwin' else set())
    for root in roots():
        if not root.is_dir(): continue
        for folder, dirs, files in os.walk(root, followlinks=False):
            if len(Path(folder).relative_to(root).parts) > 4: dirs[:] = []; continue
            for name in dirs[:] + files:
                candidate = Path(folder)/name
                if candidate.suffix.lower() not in suffixes or candidate.is_symlink(): continue
                pid = str(uuid.uuid5(uuid.NAMESPACE_URL,str(candidate.resolve())))
                result[pid] = {'id':pid,'name':candidate.stem,'format':'AU' if candidate.suffix=='.component' else 'VST3','path':str(candidate.resolve())}
                if name in dirs:dirs.remove(name)
                if len(result)>=1000:return result
    return result

async def process(payload):
    if importlib.util.find_spec('pedalboard') is None: raise HTTPException(503,'Native Plug-in-Engine ist nicht installiert.')
    try:
        async with _limit:
            with tempfile.TemporaryDirectory(prefix='creative-plugin-') as temp:
                request=Path(temp)/'request.json';response=Path(temp)/'response.json'
                request.write_text(json.dumps({**payload,'response':str(response)}))
                cmd=[sys.executable,'--plugin-worker',str(request)] if getattr(sys,'frozen',False) else [sys.executable,str(Path(__file__).resolve()),'--plugin-worker',str(request)]
                child=await asyncio.create_subprocess_exec(*cmd,stdout=asyncio.subprocess.DEVNULL,stderr=asyncio.subprocess.DEVNULL)
                try: await asyncio.wait_for(child.wait(),120)
                except (asyncio.TimeoutError,asyncio.CancelledError):
                    child.kill();await child.wait();raise
                if child.returncode or not response.exists():raise ValueError('Plug-in-Prozess fehlgeschlagen. Installation und Architektur prüfen.')
                result=json.loads(response.read_text())
                if not result.get('ok'):raise ValueError(result.get('error','Plug-in konnte nicht verarbeitet werden.'))
                return result['result']
    except (ValueError,OSError) as exc:raise HTTPException(422,str(exc)) from exc
    except asyncio.TimeoutError as exc:raise HTTPException(504,'Plug-in hat das Zeitlimit überschritten.') from exc

def plugin_path(pid):
    item=discover().get(pid)
    if not item:raise HTTPException(404,'Installiertes Plug-in nicht gefunden.')
    return item['path']

@router.get('')
async def inventory():
    return {'available':importlib.util.find_spec('pedalboard') is not None,'plugins':[{k:v for k,v in p.items() if k!='path'} for p in (await asyncio.to_thread(discover)).values()], 'formats':['VST3']+(['AU'] if sys.platform=='darwin' else []),'realtime_daw_transport':False}

@router.post('/inspect')
async def inspect(payload:dict):
    return await process({'action':'inspect','plugin':plugin_path(payload.get('plugin_id')),'plugin_name':payload.get('plugin_name')})

@router.post('/render')
async def render(payload:dict):
    from creative_library import library
    path,entry=await asyncio.to_thread(library().resolve,payload.get('asset_id'))
    if entry['kind'] not in ('audio','midi'):raise HTTPException(422,'Eine Audio- oder MIDI-Datei wählen.')
    folder=library().workspace/'native-media/plugins';folder.mkdir(parents=True,exist_ok=True)
    output=folder/(path.stem+'-'+uuid.uuid4().hex[:10]+'.wav')
    result=await process({'action':'render','plugin':plugin_path(payload.get('plugin_id')),'plugin_name':payload.get('plugin_name'),'source':str(path),'kind':entry['kind'],'output':str(output),'parameters':payload.get('parameters',{})})
    await asyncio.to_thread(library().scan)
    matches=library().search(query=output.name)['items']
    return {**result,'asset':next((e for e in matches if e['name']==output.name),None)}

def worker(request):
    data=json.loads(Path(request).read_text());response=Path(data['response'])
    try:
        import numpy as np
        import pedalboard
        from pedalboard.io import AudioFile
        names=pedalboard.VST3Plugin.get_plugin_names_for_file(data['plugin']) if data['plugin'].lower().endswith('.vst3') else []
        if len(names)>1 and not data.get('plugin_name'):
            result={'names':names,'parameters':[],'choose_plugin':True}
        else:
            plugin=pedalboard.load_plugin(data['plugin'],plugin_name=data.get('plugin_name'),initialization_timeout=10)
            params=data.get('parameters',{})
            if not isinstance(params,dict) or len(params)>128:raise ValueError('Ungültige Plug-in-Parameter.')
            for name,value in params.items():
                if name not in plugin.parameters or not isinstance(value,(float,int)) or not math.isfinite(value) or not 0<=value<=1:raise ValueError('Parameter muss ein bekannter normierter Wert zwischen 0 und 1 sein.')
                plugin.parameters[name].raw_value=float(value)
            if data['action']=='inspect':
                result={'names':names,'instrument':plugin.is_instrument,'parameters':[{'id':name,'label':name.replace('_',' '),'value':p.raw_value} for name,p in list(plugin.parameters.items())[:128]]}
            elif data['action']=='render':
                rate=44100
                if data['kind']=='midi':
                    if not plugin.is_instrument:raise ValueError('Dieses Plug-in ist kein MIDI-Instrument.')
                    from creative_library import midi_preview
                    midi=midi_preview(data['source'],for_instrument=True)
                    messages=[(bytes(message['bytes']),message['time']) for message in midi['messages']]
                    audio=plugin(messages,duration=midi['duration']+2,sample_rate=rate)
                    if not np.isfinite(audio).all():raise ValueError('Instrument erzeugte ungültiges Audio.')
                    with AudioFile(data['output'],'w',rate,audio.shape[0]) as output:output.write(audio)
                else:
                    if not plugin.is_effect:raise ValueError('Dieses Plug-in erwartet MIDI statt Audio.')
                    with AudioFile(data['source']) as source:
                        if source.duration>600 or source.num_channels>2:raise ValueError('Bis zu zehn Minuten Stereo-Audio pro Render verwenden.')
                        rate=source.samplerate
                        with AudioFile(data['output'],'w',rate,source.num_channels) as output:
                            first=True
                            while source.tell()<source.frames:
                                audio=source.read(65536);processed=plugin(audio,rate,reset=first);first=False
                                if not np.isfinite(processed).all():raise ValueError('Plug-in erzeugte ungültiges Audio.')
                                output.write(processed)
                            # Feed a bounded release tail, preserving delayed/reverb output.
                            remaining=int(rate*2)
                            while remaining>0:
                                count=min(65536,remaining);remaining-=count
                                processed=plugin(np.zeros((source.num_channels,count),dtype=np.float32),rate,reset=False)
                                if not np.isfinite(processed).all():raise ValueError('Plug-in erzeugte ungültiges Audio.')
                                output.write(processed)
                result={'rendered':True,'name':Path(data['output']).name,'samplerate':rate,'release_tail_seconds':2}
            else:raise ValueError('Unbekannte Plug-in-Aktion.')
        response.write_text(json.dumps({'ok':True,'result':result}))
    except Exception as exc:
        if data.get('output'):Path(data['output']).unlink(missing_ok=True)
        response.write_text(json.dumps({'ok':False,'error':str(exc)[:1200]}))

if __name__=='__main__' and len(sys.argv)==3 and sys.argv[1]=='--plugin-worker':worker(sys.argv[2])
