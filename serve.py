"""Local server for the walkable world:  python3 serve.py [port]   ->  http://localhost:8080"""
import functools, http.server, os, sys
class H(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".glb": "model/gltf-binary", ".json": "application/json"}
    def end_headers(self):
        self.send_header("Cache-Control", "no-cache"); super().end_headers()
    def log_message(self, *a): pass
port = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
web = os.path.join(os.path.dirname(os.path.abspath(__file__)), "web")
print(f"http://localhost:{port}  (Ctrl+C to stop)", flush=True)
http.server.ThreadingHTTPServer(("127.0.0.1", port), functools.partial(H, directory=web)).serve_forever()
