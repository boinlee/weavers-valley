"""API checks for studio/server.py (a server with stand-in models must be running on :8080)."""
import http.client, json, sys, time
V = open(sys.argv[1], "rb").read()
def rq(m, p, b=None, h={}):
    c = http.client.HTTPConnection("127.0.0.1", 8080, timeout=30); c.request(m, p, b, h); r = c.getresponse(); d = r.read(); c.close()
    try: return r.status, json.loads(d)
    except ValueError: return r.status, d
def wait(i, st=("ready", "failed", "stopped")):
    for _ in range(300):
        j = rq("GET", f"/api/worlds/{i}")[1]
        if j["status"] in st: return j
        time.sleep(.1)
    raise SystemExit("timeout " + str(j))
assert rq("GET", "/api/studio")[1] == {"studio": 1, "missing": []}
assert rq("GET", "/../studio/server.py")[0] == 404 and rq("GET", "/%2e%2e/studio/server.py")[0] == 404
assert rq("GET", "/api/studio", h={"Host": "evil.example"})[0] == 403 and rq("POST", "/api/worlds?name=a.mp4", V, {"Origin": "https://evil.example"})[0] == 403
assert rq("POST", "/api/worlds?name=a.exe", V)[0] == 400
s, j = rq("POST", "/api/worlds?name=%EC%82%B0%ED%98%B8%EC%B4%88%20%EC%98%81%EC%83%81.mp4", V); i = j["id"]; assert s == 201 and j["title"] == "산호초 영상", j
assert rq("POST", f"/api/worlds/{i}/start", b'{"clicks":[[0.3,0.4],[0.5,0.5]],"time":1.2,"lines":[[[0.1,0.1],[0.6,0.1],[0.6,7]],[[1,1]]]}')[1]["status"] == "queued"
j = wait(i); assert j["status"] == "ready" and j["world"] and j["progress"] == 1, j
w = rq("GET", f"/api/worlds/{i}/world.json")[1]; assert w["title"] == "산호초 영상" and w["actor"]["track"] and w["actor"]["scale"] > 0
for f, c in (("scene/scene.ply", 200), ("anim/animated.glb", 200), ("video.mp4", 200), ("options.json", 404), ("../../x", 404), ("log.txt", 404)): assert rq("GET", f"/api/worlds/{i}/{f}")[0] == c, f
assert rq("GET", f"/api/worlds/{i}/video.mp4", h={"Range": "bytes=0-9"}) == (206, V[:10])
rq("POST", f"/api/worlds/{i}/start", b'{"time":9}'); j = wait(i); assert j["status"] == "failed" and "작아요" in j["error"] and not j["world"], j
open(sys.argv[2] + "/oom", "w").close(); rq("POST", f"/api/worlds/{i}/start", b"{}"); time.sleep(.3); j = wait(i); assert j["status"] == "ready", j                     # out of memory once: retried in the compact mode
[open(sys.argv[2] + f, "w").close() for f in ("/oom", "/oom2")]; rq("POST", f"/api/worlds/{i}/start", b"{}"); time.sleep(.3); j = wait(i); assert j["status"] == "ready" and "지어냈어요" in j["note"] and j["old"], j      # out of memory twice: the world is finished with a made-up movement, and says so
w = rq("GET", f"/api/worlds/{i}/world.json")[1]["actor"]; assert w["splats"] and not w["file"], w
n = open(sys.argv[2] + "/calls.txt").read().count("step1"); rq("POST", f"/api/worlds/{i}/better"); time.sleep(.3); j = wait(i); assert j["status"] == "ready" and not j["note"] and not j["old"], j
assert open(sys.argv[2] + "/calls.txt").read().count("step1") == n and rq("GET", f"/api/worlds/{i}/world.json")[1]["actor"]   # resumed, not redone
rq("POST", f"/api/worlds/{i}/start", b"{}"); time.sleep(.6); rq("POST", f"/api/worlds/{i}/stop"); assert wait(i)["status"] == "stopped"
rq("POST", f"/api/worlds/{i}/resume"); assert wait(i)["status"] == "ready"
import pathlib; A = pathlib.Path(sys.argv[2]); mark = A / "models/triposplat/vae/triposplat_vae_decoder_fp16.safetensors"; ran = lambda name: sum(l.startswith(name) for l in (A / "calls.txt").read_text().splitlines()); world = lambda: rq("GET", f"/api/worlds/{i}/world.json")[1]["actor"]
def again(): rq("POST", f"/api/worlds/{i}/start", b"{}"); time.sleep(.3); j = wait(i); assert j["status"] == "ready", j; return world()
w = world(); n = ran("step3_splat"); assert w["splats"] == "anim/hero.json" and n == 0, w                     # without the newer model: the surface of the mesh, covered with splats
assert rq("GET", f"/api/worlds/{i}/anim/hero.json")[1]["count"] > 1000 and rq("GET", f"/api/worlds/{i}/splat.npz")[0] == 404
mark.parent.mkdir(parents=True, exist_ok=True); mark.touch(); shapes = ran("step3_character"); w = again(); assert ran("step3_splat") == 1 and ran("step3_character") == shapes and w["splats"] and rq("GET", f"/api/worlds/{i}")[1]["progress"] == 1
body = lambda: sum("--body" in l for l in (A / "calls.txt").read_text().splitlines()); assert body() == 1; (A / "nobody").touch(); assert again()["splats"] and body() == 2 and ran("step3_character") == shapes + 1; (A / "nobody").unlink(); (A / "badbody").touch(); m = ran("step4_move"); assert again()["splats"] and ran("step4_move") == m + 2 and ran("step3_character") == shapes + 2 and not (A / f"worlds/{i}/laid.npz").exists()      # the motion is computed on the new body; only when that is impossible is the older shape made
(A / "nosplat").touch(); assert again()["splats"] and ran("step3_character") == shapes + 3; (A / "nosplat").unlink()                                    # the newer model fails: goes on without it
(A / "nodress").touch(); w = again(); assert "splats" not in w and w["file"] == "anim/animated.glb", w; (A / "nodress").unlink()
m, b = ran("step4_move"), body(); assert rq("GET", f"/api/worlds/{i}")[1]["old"]; rq("POST", f"/api/worlds/{i}/better"); time.sleep(.3); j = wait(i); assert j["status"] == "ready" and not j["old"] and world()["splats"] and ran("step4_move") == m and body() == b, j; mark.unlink()      # an older world gets the new character without computing the motion again      # even the colours fail: the painted mesh
# ---- the surroundings, photos, and never ending without a world
mark.touch(); flag, off, it = lambda n: (A / n).touch(), lambda n: (A / n).unlink(), lambda: rq("GET", f"/api/worlds/{i}")[1]
again(); assert it()["note"] == "" and rq("GET", f"/api/worlds/{i}/around/around.json")[1]["depth"] and rq("GET", f"/api/worlds/{i}/around/pano.jpg")[0] == 200 and rq("GET", f"/api/worlds/{i}/around/pano.png")[0] == 404
flag("nopaint"); n = ran("step2_paint"); again(); off("nopaint"); j = it(); assert ran("step2_paint") == n + 2 and "이어 붙였어요" in j["note"] and j["old"], j                     # tried again without the graphics card, then goes on without it
flag("aroundoom"); n = ran("step2_around"); rq("POST", f"/api/worlds/{i}/better"); time.sleep(.3); j = wait(i); off("aroundoom"); assert j["status"] == "ready" and not j["note"] and not j["old"] and ran("step2_around") == n + 2, j                     # too little graphics memory: done without the card
flag("noaround"); again(); off("noaround"); assert "이어 붙였어요" in it()["note"]
have = A / "models/paint/unet/diffusion_pytorch_model.fp16.safetensors"; have.parent.mkdir(parents=True, exist_ok=True); have.touch(); hid = lambda: sum("--behind" in l for l in (A / "calls.txt").read_text().splitlines()); n = hid(); again(); assert hid() == n + 1 and not it()["note"]; flag("nomend"); again(); off("nomend"); assert hid() == n + 2 and not it()["note"] and not it()["old"], it(); have.unlink(); again(); assert hid() == n + 2      # what the hero hides is painted when the model is there; without it nothing else changes
[flag(x) for x in ("nosplat", "noshape")]; m = ran("step4_move"); assert again()["splats"] and ran("step3_relief") == 1 and ran("step4_move") == m + 1; flag("norelief"); assert again() is None and "배경만" in it()["note"] and not it()["hero"] and it()["world"], it(); [off(x) for x in ("nosplat", "noshape", "norelief")]
m, q = ran("step4_move"), ran("step3_splat"); rq("POST", f"/api/worlds/{i}/start", b'{"land":true,"time":0}'); time.sleep(.3); j = wait(i); w = rq("GET", f"/api/worlds/{i}/world.json")[1]; assert j["status"] == "ready" and w["land"] and not w["actor"] and w["grow"] > 0 and ran("step3_splat") == q and ran("step4_move") == m, (j, w)
s, k = rq("POST", "/api/worlds?name=%EA%B3%A0%EC%96%91%EC%9D%B4.HEIC", b"x" * 900); k = k["id"]; assert s == 201 and rq("GET", f"/api/worlds/{k}")[1]["still"] and rq("POST", f"/api/worlds/{k}/preview")[1] == {"file": "preview.jpg", "still": True} and rq("GET", f"/api/worlds/{k}/preview.jpg")[0] == 200
rq("POST", f"/api/worlds/{k}/start", b'{"clicks":[[0.5,0.5]],"time":0}'); time.sleep(.3); j = wait(k); w = rq("GET", f"/api/worlds/{k}/world.json")[1]; assert j["status"] == "ready" and w["still"] and w["actor"]["splats"] and not w["actor"]["file"] and ran("step4_move") == m, (j, w); rq("DELETE", f"/api/worlds/{k}")      # a photo: a made-up movement, no motion model
s, k = rq("POST", "/api/worlds?name=film", b"garbage"); assert s == 201; s, r = rq("POST", f"/api/worlds/{k['id']}/preview"); assert s == 409 and "열 수 없어요" in r["error"], r; rq("DELETE", f"/api/worlds/{k['id']}"); assert rq("POST", "/api/worlds?name=a.mp4", b"")[0] == 400 and rq("POST", "/api/worlds?name=a.hwp", V)[0] == 400; mark.unlink()
if "--keep" not in sys.argv: assert rq("DELETE", f"/api/worlds/{i}")[1]["deleted"] and rq("GET", "/api/worlds")[1] == []
print("server: all checks passed")
