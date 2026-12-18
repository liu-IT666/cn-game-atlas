"""CS2 GSI local monitor. Python 3.9+, standard library only."""
import argparse
import hmac
import json
import math
import re
import threading
import time
import webbrowser
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
LIMIT = 1024 * 1024
frames = deque(maxlen=60)
lock = threading.Lock()


def clean(value, depth=0):
    if depth > 32 or isinstance(value, float) and not math.isfinite(value):
        raise ValueError
    if isinstance(value, dict):
        return {k: clean(v, depth+1) for k, v in value.items()
                if k.lower() not in ('auth', 'token')}
    if isinstance(value, list):
        return [clean(v, depth+1) for v in value]
    return value


class Monitor(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def setup(self):
        super().setup()
        self.connection.settimeout(5)

    def reply(self, code, body=b'', mime='application/json'):
        self.send_response(code)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Content-Security-Policy', "default-src 'self'; img-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
        self.end_headers()
        self.wfile.write(body)

    def allowed(self):
        host = self.headers.get('Host', '')
        return (host in self.server.hosts and
                self.headers.get('Origin', 'http://'+host) == 'http://'+host
                and self.headers.get('Sec-Fetch-Site', 'none') in ('none', 'same-origin'))

    def do_GET(self):
        if not self.allowed():
            return self.reply(403)
        if self.path.startswith('/frames?'):
            try:
                cursor = int(self.path.split('?', 1)[1])
            except ValueError:
                return self.reply(400)
            with lock:
                if frames and cursor > frames[-1][0]:
                    cursor = 0
                batch = [f for f in frames if f[0] > cursor][:10]
            return self.reply(200, json.dumps(batch, separators=(',', ':')).encode())
        pages = {'/': ('index.html', 'text/html; charset=utf-8'),
                 '/monitor.js': ('monitor.js', 'text/javascript'),
                 '/monitor.css': ('monitor.css', 'text/css'),
                 '/atlas.json': ('atlas.json', 'application/json')}
        if self.path not in pages:
            return self.reply(404)
        path, mime = pages[self.path]
        self.reply(200, (ROOT / path).read_bytes(), mime)

    def do_POST(self):
        if not self.allowed():
            return self.reply(403)
        if self.path != self.server.endpoint:
            return self.reply(404)
        try:
            size = int(self.headers.get('Content-Length', '0'))
            if not 0 < size <= LIMIT:
                return self.reply(413)
            data = json.loads(self.rfile.read(size).decode('utf-8'))
            if not isinstance(data, dict) or not data:
                raise ValueError
            if self.server.token:
                auth = data.get('auth')
                token = auth.get('token') if isinstance(auth, dict) else None
                if not isinstance(token, str) or not hmac.compare_digest(token.encode(), self.server.token):
                    return self.reply(401)
            payload = clean(data)
        except (ValueError, RecursionError):
            return self.reply(400)
        with lock:
            frames.append((frames[-1][0]+1 if frames else 1, round(time.time()*1000), payload))
        self.reply(200, b'{}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=3000)
    parser.add_argument('--cfg', type=Path)
    parser.add_argument('--no-browser', action='store_true')
    args = parser.parse_args()
    cfg = args.cfg or ROOT / 'gamestate_integration_atlas.cfg'
    port, endpoint, token = args.port, '/', ''
    if args.cfg or cfg.exists():
        fields = dict(re.findall(r'"(uri|token)"\s+"([^"]+)"', cfg.read_text(encoding='utf-8-sig')))
        url = urlsplit(fields.get('uri', ''))
        if url.scheme != 'http' or url.hostname not in ('localhost', '127.0.0.1'):
            parser.error('请用 http://127.0.0.1 重新生成本机配置')
        port, endpoint, token = url.port or 80, url.path or '/', fields.get('token', '')
        if url.query:
            endpoint += '?' + url.query
    if not 1 <= port <= 65535:
        parser.error('端口应为 1–65535')
    try:
        server = ThreadingHTTPServer(('127.0.0.1', port), Monitor)
    except OSError as exc:
        parser.error(f'端口 {port} 不可用，请检查占用或权限。{exc}')
    server.hosts = {h+':'+str(port) for h in ('localhost', '127.0.0.1')}
    if port == 80:
        server.hosts.update(['localhost', '127.0.0.1'])
    server.endpoint, server.token = endpoint, token.encode()
    home = f'http://127.0.0.1:{port}/'
    print('CS2 GSI •', home, '  Ctrl+C 停止', flush=True)
    if not args.no_browser:
        webbrowser.open(home)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
