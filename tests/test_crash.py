"""Accident checks for studio/server.py with stand-in models: python3 tests/test_crash.py clip.mp4 <VALLEY_AI folder prepared as in fake_ai.sh>
Starts and stops its own servers. Every world it makes lives in a temporary folder."""
import http.client, json, os, signal, subprocess, sys, tempfile, threading, time
from pathlib import Path
CLIP, AI = open(sys.argv[1], "rb").read(), Path(sys.argv[2]).resolve(); ROOT = Path(__file__).resolve().parent.parent; PORT = int(os.environ.get("PORT", "8099")); T = Path(tempfile.mkdtemp()); (T / "bin").mkdir()
for n in ("systemd-inhibit", "gnome-session-inhibit"):                                      # stand-ins that show whether they are running
    (T / "bin" / n).write_text(f"#!/bin/bash\necho $$ >> {T}/awake.txt\nwhile [ $# -gt 0 ] && [ \"$1\" != setpriv ] && [ \"$1\" != sleep ]; do shift; done\n\"$@\" & wait\n"); (T / "bin" / n).chmod(0o755)
for f in ("slow", "net", "oom", "oom2", "slow.pid"): (AI / f).unlink(missing_ok=True)
def rq(m, p, b=None, h={}, c=None):
    k = c or http.client.HTTPConnection("127.0.0.1", PORT, timeout=30); k.request(m, p, b, h); r = k.getresponse(); d = r.read()
    if not c: k.close()
    try: return r.status, json.loads(d)
    except ValueError: return r.status, d
def serve():
    p = subprocess.Popen([sys.executable, str(ROOT / "studio/server.py"), str(PORT)], env={**os.environ, "VALLEY_AI": str(AI), "VALLEY_WORLDS": str(T / "worlds"), "PATH": f"{T}/bin:" + os.environ["PATH"]}, stdout=open(T / "server.log", "a"), stderr=subprocess.STDOUT)
    for _ in range(80):
        try: rq("GET", "/api/studio"); return p
        except OSError: time.sleep(.1)
    raise SystemExit("server did not start: " + (T / "server.log").read_text())
def until(f, t=25):
    e = time.time() + t
    while time.time() < e:
        r = f()
        if r: return r
        time.sleep(.05)
    raise SystemExit("timeout: " + repr(f()))
def alive(pid):
    try: return "Z" not in Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()[0]
    except OSError: return False
def new(): return rq("POST", "/api/worlds?name=a.mp4", CLIP)[1]["id"]
def go(i, b=b"{}"): return rq("POST", f"/api/worlds/{i}/start", b)
get = lambda i: rq("GET", f"/api/worlds/{i}")[1]; awake = lambda: [p for p in (T / "awake.txt").read_text().split() if alive(p)]

p = serve()
# live preview
assert rq("POST", "/api/look", b"{}") == (200, {"ready": 1}); s, r = rq("POST", "/api/look", json.dumps({"image": "x", "points": [[.3, .4]]}).encode()); assert s == 200 and len(r["lines"][0]) == 4, r
assert rq("POST", "/api/look", json.dumps({"image": "bad", "points": [[.3, .4]]}).encode())[0] == 409 and rq("POST", "/api/look", json.dumps({"image": "x", "points": [[.3, .4], [.5, .5]]}).encode())[0] == 200; print("ok preview")
# the place can be entered while the character is still being made; clicks reach the model step
(AI / "slow").touch(); i = new(); go(i, b'{"clicks":[[0.3,0.4],[0.5,2]],"time":1.2,"lines":[[[0.1,0.1],[0.6,0.1],[0.6,7]],[[1,1]]]}'); j = until(lambda: (AI / "slow.pid").exists() and (lambda j: j["world"] and j)(get(i))); assert j["status"] == "running" and not j["hero"] and j["poster"] > 1e12, j
w = rq("GET", f"/api/worlds/{i}/world.json")[1]; assert w["actor"] is None and w["grow"] > 0 and w["fov"] > 0; O = json.loads((T / "worlds" / i / "options.json").read_text()); assert O["clicks"] == [[.3, .4], [.5, 1.0]] and O["lines"] == [[[.1, .1], [.6, .1], [.6, 1.0]]]; assert len(awake()) == 2, "keeps the computer awake"; print("ok early world")
# stop really ends the calculation and lets the computer sleep again
pid = int((AI / "slow.pid").read_text()); rq("POST", f"/api/worlds/{i}/stop"); until(lambda: get(i)["status"] == "stopped"); assert not alive(pid); until(lambda: not awake()); print("ok stop")
# closing the terminal window (SIGHUP) and a hard kill leave nothing running
for sig in (signal.SIGHUP, signal.SIGKILL):
    (AI / "slow.pid").unlink(); rq("POST", f"/api/worlds/{i}/resume"); pid = until(lambda: (AI / "slow.pid").exists() and (AI / "slow.pid").read_text().strip()); time.sleep(.2); assert alive(pid) and awake(); p.send_signal(sig); p.wait(10); until(lambda: not alive(pid), 5); until(lambda: not awake(), 5); p = serve(); j = get(i); assert j["status"] in ("failed", "stopped") and j["world"], j
print("ok window closed, killed")
# deleting a world while it is being made must not break the next one
(AI / "slow.pid").unlink(); rq("POST", f"/api/worlds/{i}/resume"); until(lambda: (AI / "slow.pid").exists()); assert rq("DELETE", f"/api/worlds/{i}")[0] == 200; (AI / "slow").unlink(); k = new(); go(k); assert until(lambda: (lambda j: j["status"] in ("ready", "failed") and j)(get(k)))["status"] == "ready"; assert get(k)["hero"]; print("ok delete while running")
# a step dies but something it started lives on and holds the output: noticed within seconds
(AI / "slow").touch(); (AI / "slow.pid").unlink(missing_ok=True); go(k); pid = int(until(lambda: (AI / "slow.pid").exists() and (AI / "slow.pid").read_text().strip())); (AI / "slow").unlink(); t0 = time.time(); os.kill(pid, signal.SIGKILL); j = until(lambda: (lambda j: j["status"] in ("ready", "failed") and j)(get(k)), 25); assert j["status"] == "ready" and j["world"] and j["hero"], j; assert time.time() - t0 < 18; print("ok half-dead step")      # one step dies: the world is finished another way
# a model file is missing: fetched once, then it works
(AI / "net").touch(); go(k); assert until(lambda: (lambda j: j["status"] in ("ready", "failed") and j)(get(k)))["status"] == "ready"; (AI / "net").unlink(); print("ok missing model file")
# many requests at once while worlds come and go; one connection used again after an error
bad = []
def poke():
    for _ in range(60):
        s, r = rq("GET", "/api/worlds"); s != 200 and bad.append(r)
ts = [threading.Thread(target=poke) for _ in range(6)]; [t.start() for t in ts]; ids = [new() for _ in range(25)]; [rq("DELETE", f"/api/worlds/{x}") for x in ids]; [t.join() for t in ts]; assert not bad, bad[:2]
c = http.client.HTTPConnection("127.0.0.1", PORT, timeout=10); assert rq("POST", "/api/worlds/000000000000/start", b"{}", c=c)[0] == 404; assert rq("GET", "/api/studio", c=c)[0] == 200; c.close(); print("ok many requests")
p.terminate(); p.wait(10); L = (T / "server.log").read_text(); assert "Traceback" not in L, L[-1500:]; print("crash checks: all passed")
