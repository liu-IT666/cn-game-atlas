"""Smoke test the actual downloadable ZIP with a loopback-only configuration."""
import json
import socket
import subprocess
import sys
import tempfile
from http.client import HTTPConnection
from pathlib import Path
from zipfile import ZipFile

with tempfile.TemporaryDirectory() as tmp:
    with ZipFile(Path(__file__).resolve().parents[1]/'resources/cs2-gsi-receiver.zip') as archive:
        archive.extractall(tmp)
    root = Path(tmp)/'CS2-GSI'
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    (root/'gamestate_integration_atlas.cfg').write_text(
        '"CS2 Atlas HUD"\n{\n"uri" "http://127.0.0.1:%d/hud"\n"auth" { "token" "sample" }\n}' % port)
    proc = subprocess.Popen([sys.executable, 'receiver.py', '--no-browser'], cwd=root, stdout=subprocess.PIPE)
    try:
        assert str(port).encode() in proc.stdout.readline()
        def request(path, code, data=None, headers=None):
            client = HTTPConnection('127.0.0.1',port,timeout=3)
            client.request('GET' if data is None else 'POST', path, data, headers or {})
            resp = client.getresponse()
            result = resp.read()
            client.close()
            assert resp.status == code, (resp.status, code)
            return result
        request('/', 200)
        request('/receiver.py', 404)
        request('/frames?0', 403, headers={'Host':'example.org'})
        request('/hud', 400, b'{')
        request('/hud', 401, b'{"player":{}}')
        request('/hud', 401, b'{"auth":{"token":"wrong"}}')
        payload = b'{"auth":{"token":"sample"},"player":{"state":{"health":72}}}'
        request('/hud', 403, payload, {'Origin':'https://example.org'})
        request('/hud', 200, payload)
        assert json.loads(request('/frames?0', 200))[0][2] == {'player':{'state':{'health':72}}}
        assert json.loads(request('/frames?1', 200)) == []
        assert json.loads(request('/atlas.json', 200))['images']['weapons/weapon_ak47/icon.svg'].startswith('data:image/')
        print('Receiver checks passed')
    finally:
        proc.terminate()
        proc.wait()
