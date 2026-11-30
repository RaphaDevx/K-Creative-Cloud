"""Shared asset catalogue; editor documents remain the source of truth."""
import asyncio
import json
import os
from pathlib import Path
import struct
import threading
import time
import unicodedata
import uuid

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse

KINDS = {'2d': {'.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.tif', '.tiff', '.psd'},
         '3d': {'.scene3d', '.blend', '.obj', '.gltf', '.glb', '.stl', '.fbx', '.step'},
         'midi': {'.mid', '.midi'}, 'audio': {'.wav', '.mp3', '.flac', '.ogg', '.aif', '.aiff', '.m4a'},
         'video': {'.mp4', '.mov', '.webm', '.mkv'}}
SKIP = {'node_modules', 'target', '__pycache__', 'venv', 'build', '.git', 'dist'}

def folded(text):
    return ''.join(c for c in unicodedata.normalize('NFKD', text.casefold()) if not unicodedata.combining(c))

def kind(path):
    return next((name for name, suffixes in KINDS.items() if path.suffix.lower() in suffixes), 'other')

class Library:
    def __init__(self, workspace):
        self.workspace = Path(workspace).resolve()
        self.workspace.mkdir(parents=True, exist_ok=True)
        self.catalog = self.workspace / '.creative-library.json'
        self.lock = threading.RLock()
        self.entries = {}
        self.scanned = False
        self.truncated = False
        self.data = {'roots': {str(uuid.uuid5(uuid.NAMESPACE_URL, str(self.workspace))): str(self.workspace)}, 'assets': {}}
        if self.catalog.exists():
            self.data = json.loads(self.catalog.read_text())

    def save(self):
        temp = self.catalog.with_name('.creative-library-' + uuid.uuid4().hex + '.tmp')
        try:
            with temp.open('x', encoding='utf-8') as stream:
                json.dump(self.data, stream, ensure_ascii=False)
                stream.flush(); os.fsync(stream.fileno())
            os.replace(temp, self.catalog)
        finally:
            temp.unlink(missing_ok=True)

    def add_root(self, path):
        root = Path(path).expanduser().resolve(strict=True)
        if not root.is_dir():
            raise ValueError('Ein Projektordner ist erforderlich.')
        if root == Path(root.anchor) or str(root) in ('/home', '/Users', '/etc', '/proc', '/sys'):
            raise ValueError('Bitte einen konkreten Projektordner wählen.')
        with self.lock:
            rid = str(uuid.uuid5(uuid.NAMESPACE_URL, str(root)))
            self.data['roots'][rid] = str(root)
            self.save(); self.scanned = False
            return {'id': rid, 'name': root.name}

    def scan(self):
        with self.lock:
            entries = {}; started = time.monotonic(); self.truncated = False
            # A file under overlapping roots appears only once.
            seen = set()
            for rid, value in self.data['roots'].items():
                root = Path(value)
                if not root.is_dir():
                    continue
                for folder, dirs, files in os.walk(root, followlinks=False):
                    dirs[:] = sorted(d for d in dirs if not d.startswith('.') and d not in SKIP and not (Path(folder) / d).is_symlink())
                    for name in sorted(files):
                        if name.startswith('.') or Path(name).suffix.lower() in {'.db', '.sqlite', '.sqlite3', '.lock', '.log', '.tmp'}:
                            continue
                        path = Path(folder) / name
                        if path.is_symlink() or not path.is_file() or str(path) in seen:
                            continue
                        seen.add(str(path))
                        rel = path.relative_to(root).as_posix()
                        key = rid + '/' + rel
                        stored = self.data['assets'].get(key, {})
                        aid = stored.get('id', str(uuid.uuid5(uuid.UUID(rid), rel)))
                        try:
                            stat = path.stat()
                        except OSError:
                            continue
                        entries[aid] = {'id': aid, 'root_id': rid, 'root': root.name, 'path': rel, 'name': path.name,
                                        'folder': path.parent.relative_to(root).as_posix(), 'project': rel.split('/')[0] if '/' in rel else root.name,
                                        'kind': kind(path), 'tags': stored.get('tags', []), 'collection': stored.get('collection', ''),
                                        'bytes': stat.st_size, 'modified_ns': str(stat.st_mtime_ns)}
                        if len(entries) >= 50000 or time.monotonic() - started > 12:
                            self.truncated = True; break
                    if self.truncated: break
                if self.truncated: break
            self.entries = entries; self.scanned = True
            return len(entries)

    def search(self, query='', category='', root_id='', folder='', limit=250, sort='name'):
        with self.lock:
            if not self.scanned: self.scan()
            words = folded(query[:300]).split()
            rows = [e.copy() for e in self.entries.values() if (not category or e['kind'] == category)
                    and (not root_id or e['root_id'] == root_id)
                    and (not folder or e['folder'] == folder or e['folder'].startswith(folder.rstrip('/') + '/'))
                    and all(w in folded(' '.join([e['name'], e['path'], e['project'], e['collection'], *e['tags']])) for w in words)]
            if sort not in ('name','modified','size','project'): raise ValueError('Unbekannte Sortierung.')
            rows.sort(key=(lambda e: -int(e['modified_ns'])) if sort=='modified' else (lambda e: -e['bytes']) if sort=='size' else (lambda e: (e['project'].casefold(),e['name'].casefold())) if sort=='project' else (lambda e: (e['name'].casefold(),e['path'])))
            return {'items': rows[:max(1, min(500, limit))], 'total': len(rows), 'indexed': len(self.entries), 'truncated': self.truncated,
                    'roots': [{'id': rid, 'name': Path(p).name} for rid, p in self.data['roots'].items()],
                    'folders': sorted({(e['root_id'], e['folder']) for e in self.entries.values()})}

    def resolve(self, aid):
        with self.lock:
            if not self.scanned: self.scan()
            if not isinstance(aid,str) or len(aid)>64: raise ValueError('Ungültige Datei-ID.')
            if aid not in self.entries: raise ValueError('Datei nicht im Index. Bibliothek aktualisieren.')
            entry = self.entries[aid]
            root = Path(self.data['roots'][entry['root_id']]).resolve()
            path = root / entry['path']
            if any((root / Path(*Path(entry['path']).parts[:i])).is_symlink() for i in range(1, len(Path(entry['path']).parts) + 1)):
                raise ValueError('Symbolische Verknüpfungen sind keine Bibliotheksdateien.')
            if not path.resolve().is_relative_to(root) or not path.is_file(): raise ValueError('Datei nicht mehr verfügbar.')
            return path, entry.copy()

    def update(self, aid, tags=None, collection=None, name=None, expected_modified_ns=None):
        with self.lock:
            path, entry = self.resolve(aid)
            if expected_modified_ns is not None and str(path.stat().st_mtime_ns) != str(expected_modified_ns):
                raise ValueError('Datei wurde geändert. Vor dem Umbenennen aktualisieren.')
            if name is not None:
                if not isinstance(name, str) or not name.strip() or len(name) > 180 or name in ('.', '..') or name.startswith('.') or any(c in name for c in '/\\:\0'):
                    raise ValueError('Ungültiger Dateiname.')
                if Path(name).suffix.lower() != path.suffix.lower(): raise ValueError('Die Dateiendung muss erhalten bleiben.')
            if tags is not None and (not isinstance(tags, list) or len(tags) > 32 or any(not isinstance(t, str) or not t.strip() or len(t) > 64 for t in tags)):
                raise ValueError('Bis zu 32 Tags mit jeweils 64 Zeichen verwenden.')
            if collection is not None and (not isinstance(collection, str) or len(collection) > 100): raise ValueError('Ungültige Sammlung.')
            if name is not None and name != path.name:
                pids = self.data.get('leases', {}).get(aid, [])
                live = []
                for pid in pids:
                    try: os.kill(pid, 0)
                    except ProcessLookupError: continue
                    except PermissionError: pass
                    live.append(pid)
                if live: raise ValueError('Diese Datei ist im nativen Editor geöffnet. Vor dem Umbenennen das Dokumentfenster schliessen.')
                self.data.get('leases', {}).pop(aid, None)
            old_key = entry['root_id'] + '/' + entry['path']
            changed = name is not None and name != path.name
            original = path
            if changed:
                if expected_modified_ns is None: raise ValueError('Zum Umbenennen ist die beobachtete Dateiversion erforderlich.')
                target = path.with_name(name)
                # A hard-link move cannot overwrite an existing target, including dangling symlinks.
                observed = path.stat()
                os.link(path, target, follow_symlinks=False)
                if not os.path.samestat(observed, target.stat()) or not os.path.samestat(observed, path.stat()):
                    target.unlink(); raise ValueError('Datei wurde während der Umbenennung geändert.')
                path.unlink(); path = target
                entry.update(name=path.name, path=path.relative_to(Path(self.data['roots'][entry['root_id']])).as_posix())
            if tags is not None: entry['tags'] = sorted(set(t.strip() for t in tags), key=str.casefold)
            if collection is not None: entry['collection'] = collection.strip()
            previous = dict(self.data['assets'])
            self.data['assets'].pop(old_key, None)
            self.data['assets'][entry['root_id'] + '/' + entry['path']] = {k: entry[k] for k in ('id', 'tags', 'collection')}
            try: self.save()
            except Exception:
                self.data['assets'] = previous
                if changed:
                    os.link(path, original, follow_symlinks=False); path.unlink()
                raise
            self.entries[aid] = entry
            return entry

    def scene(self, aid):
        path, entry = self.resolve(aid)
        if path.suffix.lower() != '.scene3d' or path.stat().st_size > 16 * 1024 * 1024: raise ValueError('Eine scene3d-Datei bis 16 MiB wählen.')
        data = json.loads(path.read_text())
        scene = data.get('scene', {})
        if not isinstance(scene.get('objects'), list) or len(scene['objects']) > 256: raise ValueError('Ungültige Szene.')
        # Preview is deliberately read-only; journal/agent credentials never leave the file.
        return {'scene': scene, 'revision': data.get('revision', 0), 'asset': entry}

_library = None

def library():
    global _library
    if _library is None: _library = Library(os.environ.get('K_CREATIVE_DIR', str(Path.home() / 'Documents/K-Creative')))
    return _library

router = APIRouter(prefix='/api/creative/library')

async def call(function, *args, **kwargs):
    try: return await asyncio.to_thread(function, *args, **kwargs)
    except (ValueError, OSError, json.JSONDecodeError) as exc: raise HTTPException(422, str(exc)) from exc

@router.get('')
async def search(q: str = '', kind: str = '', root: str = '', folder: str = '', limit: int = 250, sort: str = 'name'):
    return await call(library().search, q, kind, root, folder, limit, sort)

@router.post('/refresh')
async def refresh():
    return {'indexed': await call(library().scan)}

@router.post('/roots')
async def add_root(payload: dict, request: Request):
    if request.url.hostname not in ('localhost', '127.0.0.1', '::1'):
        raise HTTPException(403, 'Projektordner werden direkt am Server/Desktop freigegeben.')
    return await call(library().add_root, payload.get('path', ''))

@router.post('/metadata')
async def metadata(payload: dict):
    allowed = {'id', 'tags', 'collection', 'name', 'expected_modified_ns'}
    if set(payload) - allowed or 'id' not in payload: raise HTTPException(422, 'Ungültige Metadaten-Anfrage.')
    data = dict(payload); aid = data.pop('id')
    return await call(library().update, aid, **data)

@router.get('/file/{aid}')
async def file(aid: str):
    path, entry = await call(library().resolve, aid)
    # Never serve HTML/SVG/scripts as same-origin executable content.
    response = FileResponse(path, filename=entry['name'], content_disposition_type='attachment')
    response.headers['X-Content-Type-Options'] = 'nosniff'
    return response

@router.get('/scene/{aid}')
async def scene(aid: str):
    return await call(library().scene, aid)


def midi_preview(path, for_instrument=False):
    """Read bounded SMF format 0/1 note events, respecting tempo changes."""
    data = Path(path).read_bytes()
    if len(data) > 4 * 1024 * 1024 or data[:4] != b'MThd' or len(data) < 14: raise ValueError('Ungültige oder zu grosse MIDI-Datei.')
    length = int.from_bytes(data[4:8], 'big')
    fmt, tracks, division = struct.unpack('>HHH', data[8:14])
    if fmt not in (0, 1) or division == 0 or division & 0x8000 or tracks > 128: raise ValueError('Nur MIDI-Format 0/1 mit musikalischem Zeitraster wird unterstützt.')
    events = []; offset = 8 + length; sysex=False
    def var(buf, pos):
        value = 0
        for _ in range(4):
            if pos >= len(buf): raise ValueError('Unvollständiges MIDI-Ereignis.')
            byte = buf[pos]; pos += 1; value = (value << 7) | (byte & 127)
            if byte < 128: return value, pos
        raise ValueError('Ungültige MIDI-Zeit.')
    for track in range(tracks):
        if data[offset:offset+4] != b'MTrk': raise ValueError('MIDI-Spur fehlt.')
        size = int.from_bytes(data[offset+4:offset+8], 'big'); buf = data[offset+8:offset+8+size]
        if len(buf) != size: raise ValueError('Unvollständige MIDI-Spur.')
        offset += 8 + size; pos = tick = running = 0
        while pos < len(buf):
            delta, pos = var(buf, pos); tick += delta
            byte = buf[pos]
            if byte >= 128: pos += 1
            elif running: byte = running
            else: raise ValueError('MIDI-Status fehlt.')
            if byte == 255:
                if pos >= len(buf): raise ValueError('Unvollständiges MIDI-Metaereignis.')
                meta = buf[pos]; pos += 1; count, pos = var(buf, pos); value = buf[pos:pos+count]; pos += count
                if meta == 81 and count == 3: events.append((tick, 'tempo', int.from_bytes(value, 'big'), 0, 0))
                running = 0; continue
            if byte in (240, 247):
                sysex=True
                count, pos = var(buf, pos); pos += count; running = 0; continue
            if not 128 <= byte < 240: raise ValueError('Nicht unterstütztes MIDI-Ereignis.')
            running = byte; count = 1 if byte >> 4 in (12, 13) else 2
            value = buf[pos:pos+count]; pos += count
            if any(byte > 127 for byte in value): raise ValueError('Ungültige MIDI-Daten.')
            if len(value) != count: raise ValueError('Unvollständiges MIDI-Ereignis.')
            events.append((tick, 'raw', [byte, *value], 0, (track, byte & 15)))
            if byte >> 4 in (8, 9): events.append((tick, 'on' if byte >> 4 == 9 and value[1] else 'off', value[0], value[1], (track, byte & 15)))
            if len(events) > 100000: raise ValueError('Zu viele MIDI-Ereignisse.')
        events.append((tick, 'end', 0, 0, 0))
    tempo = 500000; seconds = 0.; last = 0; active = {}; notes = []; messages=[]
    for tick, action, pitch, velocity, channel in sorted(events, key=lambda e: (e[0], e[1] != 'tempo')):
        seconds += (tick - last) * tempo / division / 1000000; last = tick
        if action == 'tempo': tempo = pitch; continue
        if action=='raw':
            messages.append({'bytes':pitch,'time':seconds});continue
        if action=='end':continue
        key = (channel, pitch)
        if action == 'on': active.setdefault(key, []).append((seconds, velocity))
        elif key in active and active[key]:
            start, strength = active[key].pop(0)
            if start < 60 and len(notes) < 512: notes.append({'pitch': pitch, 'start': start, 'duration': min(8., 60-start, max(.001, seconds-start)), 'velocity': strength})
    if for_instrument:
        if seconds>600 or sysex:raise ValueError('Instrument-Render unterstützt bis zu zehn Minuten MIDI ohne SysEx.')
        return {'messages':messages,'duration':seconds}
    return {'notes': sorted(notes, key=lambda n: n['start']), 'duration': min(60., seconds), 'preview_limit_seconds': 60, 'synthesized_preview': True}

@router.get('/midi/{aid}')
async def midi(aid: str):
    path, entry = await call(library().resolve, aid)
    if entry['kind'] != 'midi': raise HTTPException(422, 'Keine MIDI-Datei.')
    return await call(midi_preview, path)

@router.get('/location/{aid}')
async def native_location(aid: str, request: Request):
    if request.url.hostname not in ('localhost', '127.0.0.1', '::1'): raise HTTPException(403, 'Nur am lokalen Desktop verfügbar.')
    path, entry = await call(library().resolve, aid)
    return {'path': str(path), 'kind': entry['kind']}

@router.post('/lease')
async def native_lease(payload: dict, request: Request):
    if request.url.hostname not in ('localhost', '127.0.0.1', '::1'): raise HTTPException(403, 'Nur am lokalen Desktop verfügbar.')
    aid=payload.get('id');pid=payload.get('pid')
    if not isinstance(pid,int) or isinstance(pid,bool) or pid<1: raise HTTPException(422,'Ungültiger Editorprozess.')
    lib=library()
    with lib.lock:
        lib.resolve(aid)
        leases=lib.data.setdefault('leases',{})
        pids=set(leases.get(aid,[]))
        if payload.get('release') is True:pids.discard(pid)
        else:pids.add(pid)
        if pids:leases[aid]=sorted(pids)
        else:leases.pop(aid,None)
        lib.save()
    return {'ok':True}
