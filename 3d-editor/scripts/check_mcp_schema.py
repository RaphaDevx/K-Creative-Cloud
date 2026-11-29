"""Validate advertised MCP command schemas independently of the Rust parser."""
import argparse
import json
from pathlib import Path
import subprocess
import tempfile
from jsonschema import Draft202012Validator

parser=argparse.ArgumentParser()
parser.add_argument('--binary',type=Path,default=Path(__file__).resolve().parents[1]/'target/debug/3d-editor')
args=parser.parse_args()
with tempfile.TemporaryDirectory(prefix='editor3d-schema-') as directory:
    connection=Path(directory)/'connection.json'
    connection.write_text(json.dumps({'address':'127.0.0.1:1','token':'schema-fixture-not-a-live-credential'}))
    result=subprocess.run([args.binary,'mcp','--connect',connection],input=json.dumps({'jsonrpc':'2.0','id':1,'method':'tools/list'})+'\n',capture_output=True,text=True,check=True)
    listing=json.loads(result.stdout)['result']['tools']
    tool=next(item for item in listing if item['name']=='apply')
    schema=tool['inputSchema']
    Draft202012Validator.check_schema(schema)
    validator=Draft202012Validator(schema)
    group={'expected_revision':1,'actor':'fixture','task_path':['Schema'],'label':'Kugel','commands':[{'action':'add','primitive':'sphere'}]}
    request={'scene_id':'scene','session_id':'session','group':group}
    validator.validate(request)
    for bad in [{'primitive':'sphere'},{'action':'add','primitive':'unknown'},{'action':'remove'},{'action':'shell','code':'anything'}]:
        request['group']['commands']=[bad]
        assert list(validator.iter_errors(request)),bad
    for command in [
        {'action':'translate_objects','ids':['id'],'offset':[1,0,0],'snap':None},
        {'action':'transform','id':'id','transform':{'translation':[0,0,0],'rotation_degrees':[0,0,0],'scale':[1,1,1]}},
        {'action':'move_edge','id':'id','edge':[0,1],'offset':[1,0,0]},
    ]:
        request['group']['commands']=[command]
        validator.validate(request)
print('MCP_SCHEMA_CHECK_PASSED')
