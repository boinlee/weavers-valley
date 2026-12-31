"""Revalidate generated assets on a loopback server with no project files."""
import gzip
import http.client
from http.server import ThreadingHTTPServer
import os
from pathlib import Path
import socket
import sys
import tempfile
from threading import Thread

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'studio'))
import server


def check(root):
    server.WEB = root
    class Probe(server.Handler):
        def setup(self):
            super().setup()
            # Verify the actual server socket without a wall-clock threshold.
            self.server.nodelay = self.connection.getsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY)

    with ThreadingHTTPServer(('127.0.0.1', 0), Probe) as srv:
        runner = Thread(target=srv.serve_forever, daemon=True)
        runner.start()
        c = http.client.HTTPConnection(*srv.server_address, timeout=4)

        def read(name, status, method='GET', **headers):
            c.request(method, '/'+name, headers=headers)
            response = c.getresponse()
            body = response.read()
            assert response.status == status, (name, response.status, status)
            if status == 304 or method == 'HEAD':
                assert body == b''
            return response.headers, body

        try:
            for name in ('walk.glb', 'animated.glb', 'world.json', 'pano.jpg'):
                path = root/name
                path.write_bytes(b'0123456789')
                headers, data = read(name, 200)
                assert srv.nodelay == 1
                tag = headers['ETag']
                assert tag.startswith('W/"') and headers['Cache-Control'] == 'private, no-cache'
                assert data == b'0123456789'
                for value in (tag, '*', tag[2:], '"other", '+tag):
                    head, _ = read(name, 304, **{'If-None-Match': value})
                    assert head['ETag']==tag
                read(name, 304, 'HEAD', **{'If-None-Match':tag})
                assert read(name, 200, 'HEAD')[0]['Content-Length']=='10'
                assert read(name, 206, Range='bytes=3-6')[1]==b'3456'
                assert read(name, 200, Range='bytes=3-6', **{'If-Range':tag})[1]==data
                read(name, 416, Range='bytes=12-')
                # Same URL, size and modification time, regenerated atomically.
                stamp = path.stat().st_mtime_ns
                new = root/'new'
                new.write_bytes(b'abcdefghij')
                os.utime(new, ns=(stamp,stamp))
                new.replace(path)
                head, new_data = read(name, 200, **{'If-None-Match':tag})
                assert head['ETag'] != tag and new_data == b'abcdefghij'
                path.unlink()
                read(name, 404, **{'If-None-Match':head['ETag']})
            # The browser may cache the encoded representation, but ranges
            # must remain byte offsets into the original file on disk.
            rig = b'glTF' + bytes(range(256))*300
            path = root/'walk.glb'
            path.write_bytes(rig)
            enc = {'Accept-Encoding': 'deflate, GZip;q=0.8, br'}
            bare, data = read(path.name, 200)
            zipped, body = read(path.name, 200, **enc)
            assert zipped['Vary'] == bare['Vary'] == 'Accept-Encoding'
            assert zipped['Content-Encoding'] == 'gzip' and 'Content-Encoding' not in bare
            assert gzip.decompress(body) == data == rig and len(body) < len(data)
            assert zipped['ETag'] != bare['ETag'] and int(zipped['Content-Length']) == len(body)
            head, _ = read(path.name, 200, 'HEAD', **enc)
            assert head['Content-Length'] == zipped['Content-Length'] and head['ETag'] == zipped['ETag']
            head, _ = read(path.name, 304, **enc, **{'If-None-Match': zipped['ETag']})
            assert head['Vary'] == zipped['Vary']
            assert read(path.name, 200, **{'If-None-Match': zipped['ETag']})[1] == rig
            wild, body = read(path.name, 200, **{'Accept-Encoding': '*;q=0.2'})
            assert wild['Content-Encoding'] == 'gzip' and gzip.decompress(body) == rig
            assert read(path.name, 200, **enc, **{'If-None-Match': bare['ETag']})[0]['ETag'] == zipped['ETag']
            for encoding in ('gzip;q=0', 'br', '*;q=1, gzip; q = 0.0', 'gzip;q=invalid'):
                assert read(path.name, 200, **{'Accept-Encoding': encoding})[1] == rig
            head, data = read(path.name, 206, Range='bytes=5-24', **enc)
            assert 'Content-Encoding' not in head and data == rig[5:25]
            assert head['Content-Range'] == 'bytes 5-24/' + str(len(rig))
            path.write_bytes(rig[::-1])
            head, body = read(path.name, 200, **enc, **{'If-None-Match': zipped['ETag']})
            assert head['ETag'] != zipped['ETag'] and gzip.decompress(body) == rig[::-1]
            with path.open('wb') as f:
                f.truncate((8 << 20) + 1)
            head, _ = read(path.name, 200, 'HEAD', **enc)
            assert 'Content-Encoding' not in head and 'Vary' not in head
            (root/'animated.glb').write_bytes(rig)
            assert read('animated.glb', 200, **enc)[1] == rig
            (root/'video.mp4').write_bytes(b'unmodified')
            head, data = read('video.mp4', 206, Range='bytes=2-4')
            assert 'ETag' not in head and data==b'mod'
        finally:
            c.close()
            srv.shutdown()
            runner.join()


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as tmp:
        check(Path(tmp))
    print('Asset revalidation, atomic replacement, removal, byte ranges and source exclusion passed')
