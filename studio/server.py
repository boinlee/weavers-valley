#!/usr/bin/env python3
"""Frame to World 스튜디오: 월드 + 영상 -> 세계 만들기를 한곳에서.
   python3 studio/server.py [포트] [--check]      (표준 라이브러리만 사용. 이 컴퓨터에서만 접속된다. --check: 켜자마자 자동 시험, check.py)"""
import gzip, http.server, json, os, re, shutil, signal, subprocess, sys, threading, time, uuid
from tempfile import TemporaryDirectory
from pathlib import Path
from functools import lru_cache
from hashlib import blake2s
from urllib.parse import parse_qs, unquote, urlsplit
from check import Check

ROOT = Path(__file__).resolve().parent.parent; HERE = ROOT / "studio"; WEB = ROOT / "web"
AI = Path(os.environ.get("VALLEY_AI", Path.home() / "valley-ai")); WORLDS = Path(os.environ.get("VALLEY_WORLDS", AI / "worlds"))
NUI, AM, SAM, SPLAT, PAINT = AI / "NUI-Spatial-Studio", AI / "ActionMeshV2", AI / "models" / "sam2.1-hiera-small", AI / "models" / "triposplat", AI / "models" / "paint"
NPY, APY = NUI / ".venv/bin/python", AM / ".venv/bin/python"
MAX = 20 << 30; STILL = {"jpg", "jpeg", "jfif", "png", "webp", "heic", "heif", "bmp", "avif", "tif", "tiff"}; NOT = {"exe", "zip", "rar", "7z", "pdf", "doc", "docx", "ppt", "pptx", "xls", "xlsx", "hwp", "hwpx", "txt", "mp3", "wav", "m4a", "flac", "ogg", "ply", "glb", "gltf", "obj", "fbx", "blend", "svg", "psd", "ai", "html", "json", "sh", "py"}      # 그 밖의 것은 무엇이든 받아서 열어 본다
FILES = re.compile(r"(world\.json|picked\.jpg|plate_full\.png|scene/scene\.(?:ply|spz)|anim/(?:animated|walk)\.glb|anim/hero\.json|around/(?:around\.json|pano\.jpg|ring\.spz)|preview\.(?:mp4|jpg)|video\.[a-z0-9]+)")
TYPES = {".js": "text/javascript", ".json": "application/json", ".glb": "model/gltf-binary", ".ply": "application/octet-stream", ".html": "text/html; charset=utf-8", ".css": "text/css", ".jpg": "image/jpeg", ".png": "image/png", ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".avif": "image/avif"}


@lru_cache(maxsize=128)
def _has_mesh(path, mtime):
    return bool(json.loads(path.read_text()).get("landscape"))


def has_mesh(path):
    try:
        return _has_mesh(path, path.stat().st_mtime_ns)
    except (OSError, ValueError, AttributeError):
        return False


# A read-only overlay for old jobs. The browser still receives the exact
# original world.json, and only asks for this when entering a mesh walk.
@lru_cache(maxsize=128)
def _legacy_candidate(world, modified, size):
    data = json.loads(world.read_text()).get('landscape') or {}
    if len(data.get('frames') or []) != 3:
        return False
    from fixed_yard import candidate
    from post_views import candidate as has_lost_post
    from frost_stone import candidate as has_ice
    from rock_flank import candidate as has_flank
    if candidate(data) or has_lost_post(data.get('rail')) or has_ice(data) or has_flank(data):
        return True
    court = data.get('courtyard') or {}
    fence = court.get('fence')
    if fence and data.get('panels') and not fence.get('runVersion') and not fence.get('run'):
        return True
    wall = court.get('window')
    if wall and not wall.get('paneVersion') and not wall.get('panes'):
        return True
    if not data.get('crownVersion') and data.get('floorFrame') and any(
            t.get('crown') and t.get('checks') and not t.get('envelope')
            for t in data.get('grove') or []):
        return True
    return (not data.get('surfaceVersion') and not data.get('grain')
            and ('grove' not in data or bool(data.get('grove') or data.get('panels'))))


def detail_key(job, comparison=False):
    try:
        if not APY.is_file() or not (job/'views.npz').is_file():
            return
        world = job/'world.json'
        stat = world.stat()
        if not comparison and not _legacy_candidate(world, stat.st_ctime_ns, stat.st_size):
            return
        key = []
        for name in ('world.json', 'views.npz', 'ref.png', 'scene/image.png', 'scene/camera.json',
                     'scene/scene.ply', 'track.json', 'hole.png', 'around/paint.json',
                     'multiview.json', 'triangulated.npz', *sorted(f.name for f in job.glob('video.*'))):
            p = job/name
            if p.is_file():
                s = p.stat()
                key.append((s.st_ino, s.st_ctime_ns, s.st_size))
            elif len(key) < 4:
                return
            else:
                key.append(None)
        return tuple(key)
    except (AttributeError, TypeError, ValueError, OSError):
        return


_detail_lock = threading.Lock()
_comparison_lock = threading.Lock()


@lru_cache(maxsize=16)
def _walk_detail(job, key, comparison=False):
    try:
        # The legacy stereo pass writes its frame evidence in a private
        # directory. Reclaim it even if the child times out.
        with TemporaryDirectory() as tmp:
            script = 'rock_flank.py' if comparison else 'walk_detail.py'
            result = subprocess.run([str(APY), '-B', str(HERE/script), str(job)],
                env=dict(os.environ, OPENBLAS_NUM_THREADS='1', OMP_NUM_THREADS='1',
                         PYTHONNOUSERSITE='1', TMPDIR=tmp),
                capture_output=True, timeout=8, check=True)
        if detail_key(job, comparison) == key:
            return result.stdout
    except (OSError, subprocess.SubprocessError):
        pass
    return b'{}'


class Failed(Exception): pass
class Stopped(Exception): pass


def bound(sig): return ["setpriv", "--pdeathsig", sig] if shutil.which("setpriv") else []      # 이 프로그램이 갑자기 꺼지면 같이 끝나게


def end(p, sig=signal.SIGTERM):
    try:
        if p and p.poll() is None: os.killpg(p.pid, sig)
    except ProcessLookupError: pass


class Awake:
    """만드는 동안 노트북이 절전으로 들어가지 않게 한다 (절전이 되면 그래픽카드 계산이 깨진다)"""
    def __enter__(self):
        self.ps = []; hold = [*bound("TERM"), "sleep", "infinity"]
        for c in (["systemd-inhibit", "--what=idle:sleep", "--who=Frame to World", "--why=영상으로 세계를 만드는 중", "--mode=block", *hold], ["gnome-session-inhibit", "--inhibit", "suspend", "--reason", "영상으로 세계를 만드는 중", *hold]):
            if shutil.which(c[0]):
                try: self.ps.append(subprocess.Popen([*bound("TERM"), *c], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True))
                except OSError: pass

    def __exit__(self, *a):
        for p in self.ps: end(p); p.wait()


class Look:
    """누른 곳이 어디까지 잡히는지 보여 주는 도우미(look.py). 처음 쓸 때 켜고, 한동안 안 쓰거나 만들기가 시작되면 끈다"""
    def __init__(self): self.lock = threading.Lock(); self.p = None; self.t = None

    def line(self, wait):
        t = threading.Timer(wait, self.p.kill); t.start()
        try: s = self.p.stdout.readline()
        finally: t.cancel()
        if not s: raise Failed("미리보기를 켜지 못했어요. 그대로 만들기를 눌러도 괜찮아요.")
        return json.loads(s)

    def ask(self, q):
        with self.lock:
            if self.t: self.t.cancel()
            if not self.p or self.p.poll() is not None:
                with open(AI / "look.log", "wb") as log: self.p = subprocess.Popen([str(APY), str(HERE / "look.py"), str(SAM)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=log, start_new_session=True)
                self.line(120)
            try:
                if q.get("points"):
                    self.p.stdin.write(json.dumps({"image": q["image"], "points": [[float(x), float(y)] for x, y in q["points"][:12]]}).encode() + b"\n"); self.p.stdin.flush(); r = self.line(60)
                    if "error" in r: raise Failed("미리보기를 만들지 못했어요. 그대로 만들기를 눌러도 괜찮아요.")
                    return r
                return {"ready": 1}
            finally: self.t = threading.Timer(150, self.close); self.t.daemon = True; self.t.start()

    def close(self):
        with self.lock: end(self.p); self.p = None


class Studio:
    def __init__(self):
        WORLDS.mkdir(parents=True, exist_ok=True); self.lock = threading.RLock(); self.cv = threading.Condition(self.lock); self.queue = []; self.items = {}; self.proc = None; self.now = None; self.stop = False; self.look = Look()
        for p in WORLDS.glob("*/job.json"):
            try: j = json.loads(p.read_text())
            except ValueError: continue
            if j["status"] in ("queued", "running"): j.update(status="failed", error="프로그램이 꺼져서 멈췄어요. 이어서 하기를 눌러 주세요.")
            self.items[j["id"]] = j
        threading.Thread(target=self.loop, daemon=True).start()

    def dir(self, i): return WORLDS / i

    def save(self, j, **kw):
        with self.lock:
            j.update(kw, updated=time.time()); p = self.dir(j["id"]) / "job.json"; t = p.with_suffix(".tmp")
            if not p.parent.is_dir(): return                                    # 그사이 지워진 세계
            try: t.write_text(json.dumps(j, ensure_ascii=False)); os.replace(t, p)
            except OSError as e: print("job.json:", e)                          # 저장 공간이 꽉 차도 멈추지 않는다

    def missing(self):
        m = []
        if not NPY.exists(): m.append("NUI-Spatial-Studio")
        if not APY.exists(): m.append("ActionMeshV2")
        if not (SAM / "model.safetensors").exists(): m.append("주인공 찾기 모델")
        return m

    def public(self, j):
        d = self.dir(j["id"])
        pic = d / "picked.jpg"
        # Older world.json files predate meshReverse. Share the track
        # read with the existing note and keep the cached files intact.
        track = {}
        if j["status"] == "ready":
            try:
                track = json.loads((d / "track.json").read_text())
            except (OSError, ValueError):
                pass
        detail = j["status"] == "ready" and detail_key(d) is not None
        return {"walkDetail": detail, "meshReverse": bool(track.get("reverse")), **{k: j.get(k) for k in ("id", "title", "status", "error", "message", "progress", "created", "seconds", "route", "stop")}, "scene": (d / "scene/scene.ply").exists() and "scene" in j.get("done", []), "world": (d / "world.json").exists(), "mesh": has_mesh(d / "world.json"), "hero": "compose" in j.get("done", []) and "actor" not in j.get("skip", []), "note": self.note(j, track.get("why")) if j["status"] == "ready" else "", "old": j["status"] == "ready" and (self.plain(d) or bool({"paint", "around", "move"} & set(j.get("skip", []))) or "dress" not in j.get("done", []) and (d / "anim/animated.glb").exists() and (d / "crops").is_dir()), "poster": pic.stat().st_mtime_ns // 1000000 if pic.exists() else 0, "video": (v := next((p.name for p in d.glob("video.*")), None)), "still": bool(v) and ((d / "preview.jpg").exists() or v.rsplit(".", 1)[-1].lower() in STILL), "preview": next((p.name for p in d.glob("preview.*") if p.suffix in (".mp4", ".jpg")), None)}

    def note(self, j, why):
        """완성됐지만 다른 방법으로 대신한 것이 있으면 그대로 알려 준다"""
        k = j.get("skip", []); return " ".join(x for x in (why, "주인공을 만들지 못해 배경만 있어요." if "actor" in k and not why and "splat" in k else "움직임은 영상을 따라가지 못해 지어냈어요." if "move" in k else None, "사방은 배경을 이어 붙였어요." if {"paint", "around"} & set(k) else None) if x)

    def plain(self, d): return (d / "scene/scene.ply").exists() and not (d / "around/around.json").exists()      # 사방 풍경이 생기기 전에 만든 세계

    def loop(self):
        while True:
            with self.cv:
                while not self.queue: self.cv.wait()
                j = self.items.get(self.queue.pop(0))
                if not j or j["status"] != "queued": continue
                self.now = j["id"]; self.stop = False
            t0 = time.time(); took = lambda: round(j.get("seconds", 0) + time.time() - t0)
            try:
                self.save(j, status="running", error=None, message="시작하고 있어요"); self.look.close()
                with Awake(): self.build(j)
                self.save(j, status="ready", progress=1, message="완성됐어요", seconds=took())
            except Stopped: self.save(j, status="stopped", message="멈췄어요", seconds=took())
            except Exception as e: self.save(j, status="failed", error=str(e) if isinstance(e, Failed) else f"예상하지 못한 문제가 생겼어요 ({type(e).__name__}: {e})", seconds=took())
            finally:
                with self.lock: self.now = self.proc = None

    def build(self, j):
        d = self.dir(j["id"]); S = str; paint = PAINT / "unet/diffusion_pytorch_model.fp16.safetensors"
        # 이름, 전체에서 차지하는 비중(끝나는 지점), 명령
        steps = [("cut", .10, [APY, HERE / "step1_cut.py", d, "--sam", SAM]),
                 ("mend", .13, [NPY, HERE / "step2_paint.py", d, NUI, PAINT, "--behind"]),      # 주인공이 끝까지 가리고 있던 곳을 그려 넣는다 (사진은 언제나)
                 ("scene", .24, [NPY, HERE / "step2_scene.py", d, NUI]),
                 ("paint", .32, [NPY, HERE / "step2_paint.py", d, NUI, PAINT]),                  # 영상에 안 나온 옆과 뒤, 하늘, 발밑을 그린다
                 ("around", .38, [NPY, HERE / "step2_around.py", d, NUI]),                      # 그 그림을 사방의 3D 공간으로
                 ("early", .38, [APY, HERE / "step5_compose.py", d]),              # 주인공이 오기 전에도 배경 세계에 들어갈 수 있게
                 ("splat", .50, [APY, HERE / "step3_splat.py", d, HERE / "triposplat", SPLAT]),      # 앞뒤 옆이 모두 있는 색 점들
                 ("body", .52, [APY, HERE / "step4_dress.py", d, "--body"]),                   # 눈에 보일 바로 그 몸으로 움직임을 계산하게
                 ("character", .58, shape_cmd := [APY, HERE / "step3_character.py", d, AM]),     # 위의 둘이 안 됐을 때만: 모양 모델. 그때는 dress가 그 표면을 점으로 덮는다
                 ("relief", .58, [APY, HERE / "step3_relief.py", d]),                           # 그것도 안 됐을 때만: 영상에 보인 앞모습만이라도
                 ("move", .97, [APY, HERE / "step4_move.py", AM, "--input", d / "crops", "--asset", d / "asset.glb", "--output", d / "anim", "--low_vram"]),
                 ("dress", .99, [APY, HERE / "step4_dress.py", d]),
                 ("compose", 1.0, [APY, HERE / "step5_compose.py", d])]
        words = {"character": "주인공을 3D로 빚고 있어요", "splat": "주인공의 앞뒤 모습을 모두 만들고 있어요", "move": "영상 속 움직임을 입히고 있어요 (가장 오래 걸려요)", "dress": "영상의 모든 장면에서 색을 모으고 있어요", "relief": "주인공의 앞모습을 일으켜 세우고 있어요"}; prev = 0; extra = {"mend": paint, "splat": SPLAT / "vae/triposplat_vae_decoder_fp16.safetensors", "body": d / "splat.npz"}      # 있으면 더 좋아지는 단계와 그때 필요한 파일
        soft = {"mend", "paint", "around", "splat", "body", "character", "relief", "move", "dress"}; J = j["done"]; note = lambda name, e: print(f"{j['title']}: {name} 단계는 건너뜁니다. {e}", flush=True); again = {"scene", "paint", "around"}; j["skip"] = []      # soft: 실패해도 남은 것으로 세계를 완성한다. again: 그래픽 메모리가 모자라면 그래픽카드 없이 다시 해 본다
        src = next(d.glob("video.*"), None)
        if src and src.suffix[1:].lower() in STILL - {"jpg", "jpeg", "jfif"} and not (d / "preview.jpg").exists():      # 투명한 PNG, HEIC 등은 먼저 평범한 그림으로
            try: self.show(j["id"])
            except (Failed, OSError, subprocess.TimeoutExpired) as e: print(f"{j['title']}: 미리 바꾸지 못했습니다. {e}", flush=True)
        for name, end, cmd in steps:
            T = json.loads((d / "track.json").read_text()) if (d / "track.json").exists() else {}; kind = T.get("kind", "film"); body = (d / "asset.glb").exists(); actor = name in ("splat", "body", "character", "relief", "move", "dress")
            if name == "mend" and (kind == "land" or T.get("hole", 0) < .006 or "scene" in J) or actor and kind == "land" or name == "body" and "move" in J or name == "character" and "body" in J or name == "relief" and body or name == "move" and (kind == "still" or not body) or name == "dress" and not body: prev = end; continue      # 주인공이 없는 배경, 사진(움직임은 dress가 지어낸다), 이미 있는 몸. 움직임이 이미 있으면(예전 세계) 몸을 바꾸지 않는다
            if name not in J and (name not in extra or extra[name].exists()):
                if name in words: self.save(j, message=words[name] if kind == "film" or name != "dress" else "주인공에 숨을 불어넣고 있어요")
                if name == "move":
                    fps = json.loads((d / "track.json").read_text())["fps"]; cmd = cmd + ["--fps", fps]
                try:
                    try: self.run(j, d, name, [S(c) for c in cmd], prev, end)
                    except Failed as e:
                        short = "그래픽 메모리" in str(e); shape = d / "asset_shape.glb"
                        if name in again and short: self.save(j, message="그래픽 메모리가 모자라 천천히 다시 해 보고 있어요"); self.run(j, d, name, [S(c) for c in cmd], prev, end, slow=True)
                        elif name != "move" or not short and not (d / "laid.npz").exists(): raise
                        else:
                            if not short:
                                print(f"{j['title']}: 새 몸으로는 움직임을 만들지 못해 모양 모델로 다시 합니다. {e}", flush=True); shutil.copy(d / "asset.glb", d / "asset_own.glb")
                                if shape.exists(): os.replace(shape, d / "asset.glb")
                                else: self.save(j, message=words["character"]); self.run(j, d, "character", [S(c) for c in shape_cmd], .52, .58); J.append("character")
                                os.replace(d / "laid.npz", d / "laid_own.npz")
                            self.save(j, message="메모리를 아끼는 방식으로 다시 해 보고 있어요" if short else "다른 방법으로 다시 해 보고 있어요"); self.run(j, d, name, [S(c) for c in cmd] + ["--half"] * short, prev, end)
                except Failed as e:
                    if name not in soft: raise
                    note(name, e); name == "mend" or j["skip"].append(name)
                    if name == "move":                                          # 움직임을 못 얻었으면 처음의 몸으로 돌아가 살아 있는 듯한 움직임을 지어낸다
                        for a, b in (("asset_own.glb", "asset.glb"), ("laid_own.npz", "laid.npz")): (d / a).exists() and os.replace(d / a, d / b)
                        (d / "anim/animated.glb").unlink(missing_ok=True); self.save(j, message="주인공에 숨을 불어넣고 있어요")
                    prev = end; continue
                J.append(name)
            prev = end; self.save(j, progress=end)
        if not json.loads((d / "world.json").read_text()).get("actor"): j["skip"].append("actor")
        for x in ("ref.ply", "plate_mend.png", "asset_own.glb", "laid_own.npz", "around/pano.png", "around/know.png", "around/copy.jpg"): (d / x).unlink(missing_ok=True)      # 만드는 동안만 쓰는 큰 파일

    def run(self, j, d, name, cmd, a, b, offline="1", slow=False):
        if self.stop: raise Stopped()
        env = {**os.environ, "HF_HUB_OFFLINE": offline, "PYTHONUNBUFFERED": "1", "PYTORCH_CUDA_ALLOC_CONF": "expandable_segments:True", "TOKENIZERS_PARALLELISM": "false", "HF_HUB_DISABLE_TELEMETRY": "1", "PYTHONWARNINGS": "ignore"}
        if slow: env.update(CUDA_VISIBLE_DEVICES="", VALLEY_CPU="1")
        env.pop("PYTHONPATH", None); vram = [0]; tail = []; err = None; t0 = time.time(); wins, win, last = 1, 0, 0
        if name == "move": wins = max(1, -(-(json.loads((d / "track.json").read_text())["frames"] - 1) // 15))      # 16프레임씩 나눠 계산한다
        with open(d / "log.txt", "a", encoding="utf-8") as log:
            log.write(f"\n===== {name} {time.strftime('%F %T')} =====\n"); log.flush()
            p = self.proc = subprocess.Popen([*bound("KILL"), *cmd], cwd=d, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, start_new_session=True)
            done = threading.Event(); threading.Thread(target=self.watch, args=(p, vram, done), daemon=True).start(); buf = b""
            if self.stop: end(p)
            while True:
                c = p.stdout.read1(4096)
                if not c: break
                buf += c; *lines, buf = re.split(rb"[\r\n]+", buf)
                for ln in lines:
                    s = ln.decode("utf-8", "replace").strip()
                    if not s: continue
                    log.write(s + "\n"); log.flush(); tail = (tail + [s])[-40:]
                    if s.startswith("::"): self.save(j, message=s[2:])
                    elif s.startswith("!!"): err = s[2:]
                    elif (m := re.search(r"(\d{1,3})%\|", s)) and (name != "move" or "Flow" in s):
                        v = int(m[1]); win += v < last - 50; last = v; self.save(j, progress=max(j.get("progress") or 0, a + (b - a) * min(.97, (min(win, wins - 1) + v / 100) / wins)))
            done.set(); rc = p.wait(); log.write(f"===== {name} 끝: 코드 {rc}, {time.time() - t0:.0f}초, 최대 VRAM {vram[0]} MiB =====\n")
        if self.stop: raise Stopped()
        if rc:
            txt = "\n".join(tail)
            if offline == "1" and re.search(r"LocalEntryNotFound|offline mode|cached snapshot|is not cached|not appear to have a file", txt): return self.run(j, d, name, cmd, a, b, "0", slow)      # 모델 파일이 빠져 있으면 받아서 다시
            if not err and re.search(r"out of memory|OutOfMemory", txt, re.I): err = "그래픽 메모리가 부족했어요. 다른 프로그램(특히 브라우저 탭)을 닫고 이어서 하기를 눌러 주세요."
            if not err and rc in (-9, 137): err = "컴퓨터 메모리가 부족해서 멈췄어요. 다른 프로그램을 닫고 이어서 하기를 눌러 주세요."
            if not err and re.search(r"No space left", txt): err = "저장 공간이 부족해요."
            what = {"cut": "주인공을 오려 내다가", "mend": "가려진 곳을 채우다가", "scene": "배경 세계를 만들다가", "paint": "화면 밖 풍경을 그리다가", "around": "사방의 풍경을 펴다가", "relief": "앞모습을 세우다가", "character": "주인공을 3D로 빚다가", "move": "움직임을 입히다가", "splat": "앞뒤 모습을 만들다가", "body": "새 몸을 준비하다가", "dress": "색을 모으다가"}.get(name, "마무리하다가")
            why = next((x for x in reversed(tail) if re.search("Error|error", x)), "")[:200]
            raise Failed(err or f"{what} 멈췄어요. " + (f"이어서 하기를 눌러도 같으면 이 문장을 알려 주세요: {why}" if why else "이어서 하기를 눌러 주세요."))

    def watch(self, p, v, done):
        smi = shutil.which("nvidia-smi")
        while p.poll() is None:
            if smi:
                try: v[0] = max(v[0], int(subprocess.run([smi, "--query-gpu=memory.used", "--format=csv,noheader,nounits"], capture_output=True, text=True, timeout=5).stdout.split()[0]))
                except Exception: smi = None
            time.sleep(1)
        if not done.wait(3):                                # 본체는 끝났는데 딸린 프로그램이 남아 붙잡고 있을 때
            try: os.killpg(p.pid, signal.SIGKILL)
            except ProcessLookupError: pass

    def add(self, title, film=None, ext=None):
        """빈 세계 하나를 준비한다. film: 이미 이 컴퓨터에 있는 영상"""
        i = uuid.uuid4().hex[:12]; d = self.dir(i); d.mkdir(parents=True)
        if film: shutil.copyfile(film, d / f"video{film.suffix}")
        j = dict(id=i, title=title[:60], status="uploaded", created=time.time(), done=[], progress=0, seconds=0, message="", error=None)
        with self.lock: self.items[i] = j; self.save(j)
        return j

    def journey(self, i):
        """Split a new upload into linked jobs without duplicating the video."""
        j = self.items[i]
        if j["status"] != "uploaded" or self.missing():
            raise Failed("새로 올린 영상으로 시작해 주세요.")
        run = subprocess.run([str(APY), str(HERE / "chapters.py"), str(self.dir(i))],
                             capture_output=True, text=True, timeout=240)
        if run.returncode:
            raise Failed("장면을 찾지 못했어요. 영상 한 장면을 직접 골라 주세요.")
        times = json.loads(run.stdout.strip().splitlines()[-1])
        if not times:
            raise Failed("한 장면이 1초 이상 이어지는 영상을 골라 주세요.")
        with self.cv:
            if self.items.get(i) is not j or j["status"] != "uploaded":
                raise Failed("이미 시작했거나 지운 영상이에요.")
            src = next(self.dir(i).glob("video.*"))
            if shutil.disk_usage(WORLDS).free < (4 + len(times)) * 2**30:
                raise Failed("여러 장면을 만들 저장 공간이 부족해요.")
            jobs = [j]
            title = j["title"][:52]
            try:
                for k in range(1, len(times)):
                    child = self.add(title)
                    jobs.append(child)
                    os.link(src, self.dir(child["id"]) / src.name)
            except OSError:
                for child in jobs[1:]:
                    self.remove(child["id"])
                raise Failed("장면을 연결할 수 없어요. 한 장면씩 만들어 주세요.")
            for k, (job, t) in enumerate(zip(jobs, times)):
                self.save(job, title=f"{title} · {k + 1:02}", route=i, stop=k)
                self.start(job["id"], {"time": t})
            return [job["id"] for job in jobs]

    def start(self, i, opt):
        with self.cv:
            j = self.items[i]
            if j["status"] in ("queued", "running"): return j
            m = self.missing()
            if m: raise Failed("아직 설치되지 않은 것이 있어요: " + ", ".join(m) + ". 받아 둔 설치 파일(setup_studio9.sh)을 한 번 더 실행해 주세요.")
            if opt is not None:                                                # 새로 고른 장면이면 처음부터
                o = {"title": j["title"]}
                if opt.get("clicks"): o["clicks"] = [[min(1, max(0, float(v))) for v in c[:2]] for c in opt["clicks"][:12]]
                if opt.get("lines"): o["lines"] = [[[min(1, max(0, float(v))) for v in c[:2]] for c in l[:4000]] for l in opt["lines"][:40] if len(l) > 2]      # 고를 때 본 윤곽
                if opt.get("time") is not None: o["time"] = max(0, float(opt["time"]))
                if opt.get("land"): o["land"] = True                            # 주인공 없이 배경만
                (self.dir(i) / "options.json").write_text(json.dumps(o)); j["done"] = []; j["progress"] = 0; j["seconds"] = 0
                for x in ("world.json", "fit.json", "asset.glb", "shape.glb", "shape.pt", "picked.jpg", "splat.npz", "splat.pt", "dress.json", "laid.npz", "asset_shape.glb", "asset_own.glb", "laid_own.npz", "track.json", "place.json", "mask.png"): (self.dir(i) / x).unlink(missing_ok=True)
                for x in ("scene", "anim", "crops", "around", "refscene"): shutil.rmtree(self.dir(i) / x, ignore_errors=True)
            self.save(j, status="queued", error=None, message="차례를 기다리고 있어요"); self.queue.append(i); self.cv.notify(); return j

    def better(self, i):
        """예전 방식으로 만든 세계: 오래 걸리는 움직임은 그대로 두고 사방의 풍경과 주인공의 모습만 새 방식으로"""
        with self.lock:
            j = self.items[i]
            if self.public(j)["old"]:
                k = set(j.get("skip", [])); out = {"compose"} | ({"paint", "around"} if self.plain(self.dir(i)) or k & {"paint", "around"} else set()) | ({"move", "dress"} if "move" in k else set()) | (set() if "dress" in j["done"] else {"splat", "dress"}); j["done"] = [x for x in j["done"] if x not in out]
        return self.start(i, None)

    def show(self, i):
        """브라우저가 보여 주지 못하는 형식(아이폰 영상과 사진, 오래된 AVI, 움직이는 GIF)을 볼 수 있는 것으로 옮긴다"""
        d = self.dir(i); src = next(d.glob("video.*")); r = subprocess.run([str(NPY), str(HERE / "preview.py"), str(src), str(d)], capture_output=True, text=True, timeout=600); got = next((p.name for p in (d / "preview.mp4", d / "preview.jpg") if p.exists()), None)
        if not got: print(r.stdout[-500:], r.stderr[-1500:], flush=True); raise Failed("이 파일은 열 수 없어요. 영상이나 사진 파일이 맞는지, 다른 프로그램에서 열리는지 확인해 주세요.")
        return {"file": got, "still": got.endswith(".jpg")}

    def halt(self, i):
        with self.lock:
            j = self.items[i]
            if i in self.queue: self.queue.remove(i); self.save(j, status="stopped", message="멈췄어요")
            elif self.now == i:
                self.stop = True; end(self.proc)

    def remove(self, i):
        self.halt(i)
        for n in range(150):
            if self.now != i: break
            if n == 60: end(self.proc, signal.SIGKILL)
            time.sleep(.1)
        with self.lock: self.items.pop(i); shutil.rmtree(self.dir(i), ignore_errors=True)


def accepts_gzip(value):
    # An explicit gzip preference overrides the wildcard, including q=0.
    wildcard = False
    for entry in value.lower().split(','):
        coding, *params = (part.strip() for part in entry.split(';'))
        if coding not in ('gzip', '*'):
            continue
        allowed = True
        for param in params:
            name, _, q = param.partition('=')
            if name.strip() == 'q':
                try:
                    allowed = 0 < float(q) <= 1
                except ValueError:
                    allowed = False
        if coding == 'gzip':
            return allowed
        wildcard = allowed
    return wildcard


class Handler(http.server.BaseHTTPRequestHandler):
    # Headers and payload use separate writes. On this loopback server,
    # a delayed ACK can hold a small module body for about 40 ms.
    disable_nagle_algorithm = True
    protocol_version = "HTTP/1.1"; studio = check = None
    def log_message(self, *a): pass

    def ok_host(self):  # 다른 웹사이트가 이 서버를 몰래 부르지 못하게
        h = (self.headers.get("Host") or "").rsplit(":", 1)[0]; o = self.headers.get("Origin")
        return h in ("localhost", "127.0.0.1") and (not o or urlsplit(o).hostname in ("localhost", "127.0.0.1"))

    def send(self, code, body, typ="application/json"):
        b = body if isinstance(body, bytes) else json.dumps(body, ensure_ascii=False).encode(); self.send_response(code); self.send_header("Content-Type", typ); self.send_header("Content-Length", str(len(b))); self.send_header("Cache-Control", "no-store")
        if self.close_connection: self.send_header("Connection", "close")
        self.end_headers()
        if self.command != "HEAD": self.wfile.write(b)

    def detail(self, data):
        if data == b'{}':
            return self.send(200, data)
        # The same input can be reinterpreted by a newer build. Validate
        # the actual bytes of the read-only overlay across server restarts.
        tag = '"' + blake2s(data, digest_size=16).hexdigest() + '"'
        matches = self.headers.get("If-None-Match", "").split(",")
        same = any(v.strip().removeprefix('W/') in ('*', tag) for v in matches)
        self.send_response(304 if same else 200)
        self.send_header("Cache-Control", "private, no-cache")
        self.send_header("ETag", tag)
        if not same:
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        if not same and self.command != "HEAD":
            self.wfile.write(data)

    def file(self, p):
        if not p.is_file(): return self.send(404, {"error": "없는 파일이에요."})
        try:
            stream = p.open("rb")
        except FileNotFoundError:
            return self.send(404, {"error": "없는 파일이에요."})
        with stream as f:
            # A regeneration can replace a file under the same URL. Always
            # revalidate and read the exact descriptor whose metadata we used.
            stat = os.fstat(f.fileno())
            n = stat.st_size
            cacheable = p.name in {"pano.jpg", "walk.glb", "animated.glb", "world.json"}
            tag = f'"{stat.st_ino:x}-{stat.st_ctime_ns:x}-{stat.st_mtime_ns:x}-{n:x}"'
            policy = "private, no-cache" if cacheable else "no-cache"
            # Compress only modest, generated walk rigs. A range always
            # addresses the unchanged GLB. Revalidate before reading or
            # compressing so a return trip does no extra work on the server.
            vary = p.name == 'walk.glb' and 65536 <= n <= (8 << 20)
            packed = vary and not self.headers.get('Range') and accepts_gzip(
                ','.join(self.headers.get_all('Accept-Encoding', [])))
            if packed:
                tag = tag[:-1] + '-gzip"'
            if cacheable:
                matches = self.headers.get("If-None-Match", "").split(",")
                if any(item.strip().removeprefix('W/') in ("*", tag) for item in matches):
                    self.send_response(304)
                    self.send_header("Cache-Control", policy)
                    self.send_header("ETag", "W/" + tag)
                    if vary:
                        self.send_header("Vary", "Accept-Encoding")
                    self.end_headers()
                    return
            a, b = 0, n-1
            m = re.fullmatch(r"bytes=([0-9]+)-([0-9]*)", self.headers.get("Range") or "")
            # A weak validator cannot confirm a partial representation.
            if cacheable and self.headers.get("If-Range"):
                m = None
            if m:
                a = int(m[1])
                b = min(b, int(m[2])) if m[2] else b
                if a > b:
                    return self.send(416, {"error": "range"})
            if packed:
                body = gzip.compress(f.read(n), compresslevel=1, mtime=0)
            self.send_response(206 if m else 200)
            self.send_header("Content-Type", TYPES.get(p.suffix.lower(), "application/octet-stream"))
            if vary:
                self.send_header("Vary", "Accept-Encoding")
            if packed:
                self.send_header("Content-Encoding", "gzip")
                self.send_header("Content-Length", str(len(body)))
            else:
                self.send_header("Content-Length", str(b-a+1))
                self.send_header("Accept-Ranges", "bytes")
            self.send_header("Cache-Control", policy)
            if cacheable:
                self.send_header("ETag", "W/" + tag)
            if m:
                self.send_header("Content-Range", f"bytes {a}-{b}/{n}")
            self.end_headers()
            if self.command == "HEAD": return
            if packed:
                self.wfile.write(body)
                return
            f.seek(a)
            left = b-a+1
            while left > 0 and (c := f.read(min(1 << 20, left))):
                self.wfile.write(c)
                left -= len(c)

    def route(self):
        S = self.studio; u = urlsplit(self.path); path = unquote(u.path); q = parse_qs(u.query); size = int(self.headers.get("Content-Length") or 0)
        if not self.ok_host(): self.close_connection = True; return self.send(403, {"error": "이 컴퓨터에서만 쓸 수 있어요."})
        if not path.startswith("/api/"):
            if self.command not in ("GET", "HEAD"): return self.send(405, {"error": "method"})
            p = (WEB / path.lstrip("/")).resolve(); p = p / "index.html" if p.is_dir() else p
            return self.file(p) if WEB.resolve() in p.parents else self.send(404, {"error": "없는 파일이에요."})
        if path == "/api/studio": return self.send(200, {"studio": 1, "missing": S.missing()})
        if path == "/api/worlds" and self.command == "GET":
            with S.lock: js = [j.copy() for j in S.items.values()]
            # A single ready shot may belong to a longer, unfinished video.
            sizes = {}
            for j in js:
                if j.get("route"):
                    sizes[j["route"]] = sizes.get(j["route"], 0) + 1
            items = [S.public(j) for j in js]
            for item in items:
                if item.get("route"):
                    item["routeSize"] = sizes[item["route"]]
            return self.send(200, sorted(items, key=lambda j: -j["created"]))
        if path.startswith("/api/check"):                                      # 자동 시험
            C, body = self.check, self.rfile.read(min(1 << 16, size)) if size else b""
            if self.command == "POST":
                if path == "/api/check/start": C.begin()
                elif path == "/api/check/stop": C.quit()
                elif path == "/api/check/seen": C.seen(json.loads(body or b"{}"))
            return self.send(200, C.view())
        if path == "/api/look" and self.command == "POST":
            if size > 12 << 20 or S.missing(): self.close_connection = True; return self.send(409, {"error": "미리보기를 쓸 수 없어요."})
            try: return self.send(200, S.look.ask(json.loads(self.rfile.read(size) or b"{}")))
            except (Failed, OSError) as e: return self.send(409, {"error": str(e)})
        if path == "/api/worlds" and self.command == "POST":
            name = q.get("name", ["영상.mp4"])[0]; ext = name.rsplit(".", 1)[-1].lower(); n = size
            if not re.fullmatch(r"[a-z0-9]{1,5}", ext) or ext == name.lower(): ext = "bin"
            if ext in NOT or not 0 < n <= MAX: self.close_connection = True; return self.send(400, {"error": "비어 있는 파일이에요." if not n else "파일이 너무 커요 (20GB까지)." if n > MAX else "영상이나 사진 파일을 골라 주세요."})
            if shutil.disk_usage(WORLDS).free < n + (4 << 30): self.close_connection = True; return self.send(507, {"error": "저장 공간이 부족해요. 4GB 이상 비워 주세요."})
            i = uuid.uuid4().hex[:12]; d = S.dir(i); d.mkdir(parents=True); left = n
            with open(d / f"video.{ext}", "wb") as f:
                while left > 0 and (c := self.rfile.read(min(1 << 20, left))): f.write(c); left -= len(c)
            if left: shutil.rmtree(d); self.close_connection = True; return
            j = dict(id=i, title=(name.rsplit(".", 1)[0] or "새 세계")[:60], status="uploaded", created=time.time(), done=[], progress=0, seconds=0, message="", error=None)
            with S.lock: S.items[i] = j; S.save(j)
            return self.send(201, S.public(j))
        m = re.fullmatch(r"/api/worlds/([0-9a-f]{12})(?:/(.+))?", path)
        if not m or m[1] not in S.items: self.close_connection = size > 0; return self.send(404, {"error": "없는 세계예요."})
        i, rest = m[1], m[2]
        if self.command in ("GET", "HEAD"):
            if not rest: return self.send(200, S.public(S.items[i]))
            if rest == "log": return self.file(S.dir(i) / "log.txt")
            if rest in ("walk-detail.json", "rock-views.json"):
                comparison = rest == "rock-views.json"
                # Serializing just this optional CPU pass also deduplicates
                # simultaneous opens. Never block studio progress or files.
                with (_comparison_lock if comparison else _detail_lock):
                    job = S.dir(i)
                    key = detail_key(job, comparison) if S.items.get(i, {}).get('status') == 'ready' else None
                    detail = _walk_detail(job, key, comparison) if key else b'{}'
                return self.detail(detail)
            return self.file(S.dir(i) / rest) if FILES.fullmatch(rest) else self.send(404, {"error": "없는 파일이에요."})
        body = self.rfile.read(min(1 << 21, size))
        if self.command == "DELETE" and not rest: S.remove(i); return self.send(200, {"deleted": True})
        if self.command == "POST" and rest == "journey":
            try: return self.send(200, {"ids": S.journey(i)})
            except (Failed, subprocess.TimeoutExpired) as e:
                return self.send(409, {"error": str(e) if isinstance(e, Failed) else "장면을 찾는 데 너무 오래 걸려요."})
        if self.command == "POST" and rest == "preview":
            try: return self.send(200, S.show(i))
            except (Failed, subprocess.TimeoutExpired) as e: return self.send(409, {"error": str(e) if isinstance(e, Failed) else "이 파일을 바꾸는 데 너무 오래 걸려요. MP4로 바꿔서 넣어 주세요."})
        if self.command == "POST" and rest in ("start", "resume", "stop", "better"):
            if rest == "stop": S.halt(i)
            elif rest == "better": S.better(i)
            else:
                try: S.start(i, json.loads(body or b"{}") if rest == "start" else None)
                except Failed as e: return self.send(409, {"error": str(e)})
            return self.send(200, S.public(S.items[i]))
        return self.send(404, {"error": "없는 주소예요."})

    def handle_any(self):
        try: self.route()
        except (BrokenPipeError, ConnectionResetError): self.close_connection = True
        except Exception as e: self.close_connection = True; print("server:", type(e).__name__, e); self.send(500, {"error": f"서버 문제: {e}"})
    do_GET = do_HEAD = do_POST = do_DELETE = handle_any


if __name__ == "__main__":
    port = next((int(a) for a in sys.argv[1:] if a.isdigit()), 8080); Handler.studio = Studio(); Handler.check = Check(Handler.studio, WEB, AI); Handler.check.url = f"http://localhost:{port}/?check"
    try: srv = http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler)
    except OSError: sys.exit(f"{port}번 포트를 다른 프로그램이 쓰고 있어요. 이미 켜져 있다면 http://localhost:{port} 을 여세요.")
    print(f"Frame to World 스튜디오: http://localhost:{port}   (끄려면 Ctrl+C)", flush=True)
    m = Handler.studio.missing()
    if m: print("영상으로 세계 만들기는 아직 쓸 수 없어요. 없는 것:", ", ".join(m))
    if "--check" in sys.argv: Handler.check.begin()
    for g in (signal.SIGTERM, signal.SIGHUP): signal.signal(g, lambda *_: sys.exit(0))      # 창을 닫아도 계산을 남겨 두지 않는다
    try: srv.serve_forever()
    except KeyboardInterrupt: pass
    finally: Handler.studio.stop = True; end(Handler.studio.proc); end(Handler.studio.look.p)
