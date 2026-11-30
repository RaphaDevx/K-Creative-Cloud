import asyncio
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from creative_security import LocalSecurity
from creative_local_ai import dispatch,endpoint,chat
import creative_library

class WorkbenchSecurityTests(unittest.TestCase):
    def test_remote_access_requires_exact_secure_origin_and_token(self):
        async def response(scheme,host,origin=None,token=None):
            headers=[(b'host',host.encode())]
            if origin:headers.append((b'origin',origin.encode()))
            if token:headers.append((b'x-k-creative-token',token.encode()))
            output=[]
            async def app(scope,receive,send):await send({'type':'http.response.start','status':200,'headers':[]})
            async def send(event):output.append(event)
            await LocalSecurity(app)({'type':'http','scheme':scheme,'headers':headers},None,send)
            return output[0]['status']
        with patch.dict(os.environ,{'K_CREATIVE_REMOTE_ORIGINS':'https://creative.example.test','K_CREATIVE_TOKEN':'public-test-fixture'}):
            self.assertEqual(asyncio.run(response('https','creative.example.test',token='public-test-fixture')),200)
            self.assertEqual(asyncio.run(response('https','creative.example.test')),403)
            self.assertEqual(asyncio.run(response('http','creative.example.test',token='public-test-fixture')),403)
            self.assertEqual(asyncio.run(response('https','evil.example.test',token='public-test-fixture')),403)
            self.assertEqual(asyncio.run(response('https','creative.example.test',origin='https://evil.example.test',token='public-test-fixture')),403)
    def test_remote_mode_without_auth_fails_closed(self):
        with patch.dict(os.environ,{'K_CREATIVE_REMOTE_ORIGINS':'https://creative.example.test','K_CREATIVE_TOKEN':''}):
            with self.assertRaises(ValueError):LocalSecurity(None)
    def test_local_endpoint_cannot_be_remote_or_credentialed(self):
        for url in ['https://example.com','http://example.com','http://user:pass@127.0.0.1:11434','http://127.0.0.1:11434/api']:
            with patch.dict(os.environ,{'K_CREATIVE_OLLAMA_URL':url}):
                with self.assertRaises(ValueError):endpoint()
    def test_unknown_or_malformed_tools_never_execute(self):
        for name,args in [('shell',{'command':'anything'}),('search_library',{'query':'bottle','kind':'3d','path':'/etc'}),('propose_tags',{'id':'missing','tags':'invalid'})]:
            with self.assertRaises(ValueError):dispatch(name,args,[])
    def test_tag_proposal_is_read_only_until_human_confirms(self):
        with tempfile.TemporaryDirectory() as directory:
            (Path(directory)/'bottle.obj').write_text('source')
            lib=creative_library.Library(directory)
            with patch.object(creative_library,'_library',lib):
                asset=lib.search()['items'][0];proposals=[]
                result=dispatch('propose_tags',{'id':asset['id'],'tags':['bottle']},proposals)
                self.assertFalse(result['applied']);self.assertEqual(len(proposals),1)
                self.assertEqual(lib.search()['items'][0]['tags'],[])
    def test_tool_protocol_includes_real_results_in_followup(self):
        with tempfile.TemporaryDirectory() as directory:
            (Path(directory)/'bottle.obj').write_text('source');lib=creative_library.Library(directory)
            responses=[{'models':[{'name':'fixture'}]},{'message':{'role':'assistant','content':'','tool_calls':[{'function':{'name':'search_library','arguments':{'query':'bottle','kind':'3d'}}}]}},{'message':{'role':'assistant','content':'Gefunden.'}}]
            with patch.object(creative_library,'_library',lib),patch('creative_local_ai.ollama',side_effect=responses) as mock:
                result=chat('fixture','Find bottle');self.assertEqual(result['events'][0]['result']['total'],1)
                payload=mock.call_args.args[1];self.assertTrue(any(m['role']=='tool' for m in payload['messages']))

class ComputeLocationTests(unittest.TestCase):
    def test_server_computes_but_tools_search_the_client_library(self):
        import creative_local_ai as ai
        with tempfile.TemporaryDirectory() as directory:
            (Path(directory)/'client-bottle.obj').write_text('source');lib=creative_library.Library(directory)
            responses=[{'models':[{'name':'fixture'}]},{'message':{'role':'assistant','content':'','tool_calls':[{'function':{'name':'search_library','arguments':{'query':'client-bottle','kind':'3d'}}}]}},{'message':{'role':'assistant','content':'Gefunden auf dem Client.'}}]
            with patch.dict(ai._compute,{'target':'server','url':'https://server.example.test','token':'public-test-fixture'}),patch.object(creative_library,'_library',lib),patch('creative_local_ai.remote_request',side_effect=responses) as remote:
                result=ai.chat('fixture','Find the client bottle')
                self.assertEqual(result['events'][0]['result']['total'],1)
                self.assertEqual(remote.call_args.args[1],'/engine/infer')
    def test_inference_route_rejects_arbitrary_runtime_options(self):
        from creative_local_ai import validate_inference,NoRedirect,scene_command
        with self.assertRaises(ValueError):validate_inference({'model':'x','messages':[],'template':'unsafe'})
        with self.assertRaises(ValueError):validate_inference({'model':'x','messages':[],'options':{'num_ctx':999999}})
        with self.assertRaises(ValueError):NoRedirect().redirect_request(None,None,302,'',{},'https://other.example.test')
        self.assertEqual(scene_command('add_primitive',{'primitive':'sphere'}),{'action':'add','primitive':'sphere'})
        with self.assertRaises(ValueError):scene_command('shell',{'command':'anything'})
        with self.assertRaises(ValueError):scene_command('add_primitive',{'primitive':'sphere','scene_id':'override'})
