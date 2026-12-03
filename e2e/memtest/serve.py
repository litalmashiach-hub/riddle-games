#!/usr/bin/env python3
"""TEST ONLY (branch test/safari-page-growth), never for merging. Serves the website build to Safari in the simulator
(the simulator shares the Mac's network, so http://127.0.0.1:<port>/ reaches it), and takes the director's marks:
a POST to ./memtest-log carries the whole list so far as JSON, written here as one JSON object per line.
  serve.py <dist dir> <port> <marks file>"""
import json, os, sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

DIST, PORT, MARKS = sys.argv[1], int(sys.argv[2]), sys.argv[3]


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def do_POST(self):
        if not self.path.split('?')[0].endswith('/memtest-log'):
            self.send_response(404); self.end_headers(); return
        body = self.rfile.read(int(self.headers.get('Content-Length') or 0))
        try:
            lines = json.loads(body.decode('utf-8'))
            tmp = MARKS + '.tmp'
            with open(tmp, 'w') as f:
                for m in lines:
                    f.write(json.dumps(m) + '\n')
            # A late POST with fewer marks never replaces a longer list.
            old = sum(1 for _ in open(MARKS)) if os.path.exists(MARKS) else 0
            if len(lines) >= old:
                os.replace(tmp, MARKS)
        except Exception as e:
            print('bad marks post:', e, file=sys.stderr)
        self.send_response(204); self.end_headers()

    def log_message(self, fmt, *args):
        pass


ThreadingHTTPServer(('127.0.0.1', PORT), partial(Handler, directory=DIST)).serve_forever()
