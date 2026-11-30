import json
import os
from pathlib import Path
import struct
import sys
import tempfile
import unittest
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from creative_library import Library, midi_preview

class LibraryTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(); self.root = Path(self.temp.name)
        (self.root/'Bottle').mkdir(); (self.root/'Song').mkdir()
        (self.root/'Bottle/wasserflasche.scene3d').write_text(json.dumps({'scene': {'objects': []}, 'revision': 2}))
        (self.root/'Song/melodie.mid').write_bytes(b'MThd'+struct.pack('>IHHH',6,0,1,480)+b'MTrk'+struct.pack('>I',13)+bytes([0,144,60,100,131,96,128,60,0,0,255,47,0]))
        self.library = Library(self.root)
    def tearDown(self): self.temp.cleanup()
    def test_cross_project_type_and_tag_search_persist(self):
        rows = self.library.search(); self.assertEqual(rows['total'],2)
        entry = self.library.search('wasser','3d')['items'][0]
        self.library.update(entry['id'],tags=['Getränk','Bottle'],collection='Produkte')
        self.assertEqual(Library(self.root).search('getrank','3d')['total'],1)
        self.assertEqual(self.library.search('', 'midi')['items'][0]['project'],'Song')
    def test_rename_preserves_id_tags_and_refuses_overwrite_and_stale_version(self):
        entry=self.library.search('wasser')['items'][0]; aid=entry['id']
        (self.root/'Bottle/taken.scene3d').write_text('untouched')
        with self.assertRaises(FileExistsError): self.library.update(aid,name='taken.scene3d',expected_modified_ns=entry['modified_ns'])
        with self.assertRaises(ValueError): self.library.update(aid,name='new.scene3d',expected_modified_ns='0')
        with self.assertRaises(ValueError): self.library.update(aid,name='../escape.scene3d',expected_modified_ns=entry['modified_ns'])
        renamed=self.library.update(aid,name='Flasche.scene3d',tags=['drink'],expected_modified_ns=entry['modified_ns'])
        self.assertEqual(renamed['id'],aid); self.assertFalse((self.root/'Bottle/wasserflasche.scene3d').exists())
        self.assertEqual(Library(self.root).search('drink')['items'][0]['id'],aid)
    def test_live_native_document_cannot_be_renamed(self):
        entry=self.library.search('wasser')['items'][0]
        self.library.data.setdefault('leases',{})[entry['id']]=[os.getpid()]
        with self.assertRaisesRegex(ValueError,'nativen Editor'):
            self.library.update(entry['id'],name='renamed.scene3d',expected_modified_ns=entry['modified_ns'])
        self.assertTrue((self.root/'Bottle/wasserflasche.scene3d').exists())
        self.library.update(entry['id'],tags=['safe metadata'])
        self.assertEqual(self.library.search('safe')['total'],1)
    def test_symlinks_and_changed_entries_cannot_escape(self):
        with tempfile.TemporaryDirectory() as outside:
            (Path(outside)/'private.wav').write_text('private')
            (self.root/'leak').symlink_to(outside,target_is_directory=True)
            self.assertEqual(self.library.search()['total'],2)
            entry=self.library.search('wasser')['items'][0]
            source=self.root/entry['path'];source.unlink();source.symlink_to(Path(outside)/'private.wav')
            with self.assertRaises(ValueError):self.library.resolve(entry['id'])
    def test_midi_uses_real_notes_and_tempo(self):
        result=midi_preview(self.root/'Song/melodie.mid')
        self.assertEqual(result['notes'][0]['pitch'],60)
        self.assertAlmostEqual(result['notes'][0]['duration'],.5)
    def test_scene_preview_contains_no_journal_or_credentials(self):
        entry=self.library.search('wasser')['items'][0]
        self.assertEqual(set(self.library.scene(entry['id'])),{'scene','revision','asset'})

class MidiInstrumentTests(unittest.TestCase):
    def test_instrument_path_preserves_control_messages_and_preview_is_separate(self):
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory)/'controllers.mid'
            track=bytes([0,176,64,127,0,144,60,90,131,96,128,60,0,0,176,64,0,0,255,47,0])
            path.write_bytes(b'MThd'+struct.pack('>IHHH',6,0,1,480)+b'MTrk'+struct.pack('>I',len(track))+track)
            data=midi_preview(path,for_instrument=True)
            self.assertEqual(data['messages'][0]['bytes'],[176,64,127])
            self.assertEqual(data['messages'][-1]['bytes'],[176,64,0])
            self.assertAlmostEqual(data['duration'],.5)
