"""Bundle the local monitor with offline thumbnails, never user configurations."""
import json
from base64 import b64encode
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
site = root / 'resources'
data = json.loads((site/'cs2-gsi.json').read_text())
atlas = {key: data[key] for key in data['fields']}
images = atlas['images'] = {}
packs = {}
for entry in json.loads((site/'cs2.json').read_text())['entries']:
    key = entry['archivePath']
    if key not in data['assets']:
        continue
    if entry.get('previewPack'):
        pack = entry['previewPack']
        if pack not in packs:
            packs[pack] = json.loads((site/'cs2-previews'/pack).read_text())
        images[key] = 'data:image/webp;base64,' + packs[pack][entry['id']]
    elif entry.get('thumbnail'):
        images[key] = 'data:image/jpeg;base64,' + b64encode((site/entry['thumbnail']).read_bytes()).decode()
with ZipFile(site/'cs2-gsi-receiver.zip', 'w') as archive:
    def write(name, payload):
        archive.writestr(ZipInfo('CS2-GSI/'+name), payload, compress_type=ZIP_DEFLATED)
    for name in ('receiver.py', 'index.html', 'monitor.css', 'monitor.js', 'README.txt'):
        write(name, (root/'receiver'/name).read_bytes())
    write('start.bat', '@echo off\r\ncd /d "%~dp0"\r\npy -3 receiver.py\r\npause\r\n')
    write('atlas.json', json.dumps(atlas, separators=(',', ':')))
print(len(images), 'previews')
