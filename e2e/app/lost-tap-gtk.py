#!/usr/bin/env python3
"""TEST ONLY (task FJMjf). WebKit on Linux (WebKitGTK 4.1) for the lost-tap test, driven line by line: one JSON request a
line on stdin, one JSON answer a line on stdout. Real touch events, from outside the page. Only for a try without a Mac.
    xvfb-run -a -s "-screen 0 1400x900x24" /usr/bin/python3 lost-tap-gtk.py <url> <width> <height>"""
import ctypes, json, os, sys, threading, time
import gi
gi.require_version('Gtk', '3.0'); gi.require_version('WebKit2', '4.1'); gi.require_version('Gdk', '3.0')
from gi.repository import Gdk, GLib, Gtk, WebKit2

URL, W, H = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
gdk, gtk, gobj = ctypes.CDLL('libgdk-3.so.0'), ctypes.CDLL('libgtk-3.so.0'), ctypes.CDLL('libgobject-2.0.so.0')


class Touch(ctypes.Structure):
    _fields_ = [('type', ctypes.c_int), ('window', ctypes.c_void_p), ('send', ctypes.c_int8), ('time', ctypes.c_uint32), ('x', ctypes.c_double), ('y', ctypes.c_double), ('axes', ctypes.c_void_p), ('state', ctypes.c_uint), ('seq', ctypes.c_void_p), ('emul', ctypes.c_int), ('device', ctypes.c_void_p), ('xr', ctypes.c_double), ('yr', ctypes.c_double)]


gdk.gdk_event_new.restype = ctypes.POINTER(Touch); gdk.gdk_event_new.argtypes = [ctypes.c_int]
gdk.gdk_event_set_device.argtypes = gdk.gdk_event_set_source_device.argtypes = [ctypes.c_void_p] * 2
gtk.gtk_main_do_event.argtypes = [ctypes.c_void_p]
gobj.g_object_ref.argtypes = [ctypes.c_void_p]; gobj.g_object_ref.restype = ctypes.c_void_p
seq = 1000


def touch(kind, x, y):
    global seq
    seq += kind == 'down'
    e = gdk.gdk_event_new({'down': 37, 'up': 39}[kind]); t = e.contents
    t.window = gobj.g_object_ref(hash(view.get_window())); t.time = int(time.monotonic() * 1000) & 0xffffffff
    t.x = t.xr = x; t.y = t.yr = y; t.seq = seq; t.emul = 1
    d = hash(Gdk.Display.get_default().get_default_seat().get_pointer()); p = ctypes.cast(e, ctypes.c_void_p)
    gdk.gdk_event_set_device(p, d); gdk.gdk_event_set_source_device(p, d); gtk.gtk_main_do_event(p)
    return False


win = Gtk.Window(); win.set_decorated(False); win.set_default_size(W, H)
view = WebKit2.WebView(web_context=WebKit2.WebContext.new_ephemeral()); win.add(view); win.show_all()
view.connect('web-process-terminated', lambda v, why: print(json.dumps(dict(note=f'page ended: {why}')), flush=True))
view.load_uri(URL)


def answer(i, **k):
    print(json.dumps(dict(id=i, **k)), flush=True)


def do(q):
    i, op = q['id'], q['op']
    if op == 'exec':
        # The answer always comes as text, so that what the page says is what the runner reads.
        code = '(() => { try { const v = (' + q['src'] + ')(' + json.dumps(q.get('arg')) + '); return JSON.stringify({ v: v === undefined ? null : v }); } catch (e) { return JSON.stringify({ e: String(e) }); } })()'

        def done(v, r):
            try: answer(i, text=v.evaluate_javascript_finish(r).to_string())
            except Exception as e: answer(i, error=str(e))
        view.evaluate_javascript(code, -1, None, None, None, done)
    elif op == 'touch':
        touch('down', q['x'], q['y']); GLib.timeout_add(q['hold'], lambda: (touch('up', q['x'], q['y']), answer(i), False)[-1])
    elif op == 'hide': view.hide(); answer(i)
    elif op == 'show': view.show(); answer(i)
    elif op == 'load': view.load_uri(q['url']); answer(i)
    elif op == 'picture':
        def shot(v, r):
            try: v.get_snapshot_finish(r).write_to_png(q['file']); answer(i)
            except Exception as e: answer(i, error=str(e))
        view.get_snapshot(WebKit2.SnapshotRegion.VISIBLE, WebKit2.SnapshotOptions.NONE, None, shot)
    elif op == 'end': answer(i); Gtk.main_quit()
    return False


def listen():
    for line in sys.stdin:
        GLib.idle_add(do, json.loads(line))
    GLib.idle_add(Gtk.main_quit)


threading.Thread(target=listen, daemon=True).start()
Gtk.main()
os._exit(0)
