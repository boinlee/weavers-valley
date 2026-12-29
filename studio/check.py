"""자동 시험: 예시 영상들을 이 컴퓨터에서 처음부터 끝까지 진짜로 만들어 보면서 단계마다 걸린 시간, 최대 그래픽 메모리, 오류를 적는다.
   python3 studio/server.py --check        결과는 화면(?check), 터미널, 다운로드 폴더의 직조공-시험결과.txt에 똑같이 남는다.
세계가 다 만들어지면 열려 있는 화면(web/js/check.js)이 세계마다 직접 들어가 여는 시간과 화면 속도를 재서 보내 온다."""
import json, re, shutil, subprocess, threading, time, unicodedata
from pathlib import Path

STEPS = (("cut", "오려 내기"), ("scene", "배경"), ("paint", "사방 그림"), ("around", "사방 3D"), ("splat", "몸"), ("character", "예비 몸"), ("move", "움직임"), ("dress", "색"))
QUIET = 60      # 초. 이보다 오래 조용하면 터미널에 한 줄
LINE = re.compile(r"^===== (\w+) (?:끝: 코드 (-?\d+), (\d+)초, 최대 VRAM (\d+) MiB|(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)) =====$", re.M)


def clock(s): s = int(round(s)); return f"{s}초" if s < 60 else f"{s // 60}분 {s % 60}초"
def wide(s): return sum(2 if unicodedata.east_asian_width(c) in "WF" else 1 for c in s)
def pad(s, n): return " " * (n - wide(s)) + s


def steps(d):
    """log.txt에 적힌 단계들: 이름, 시작, 걸린 시간, 끝난 코드, 최대 VRAM"""
    out = []
    try: t = (d / "log.txt").read_text("utf-8", "replace")
    except OSError: return out
    for m in LINE.finditer(t):
        if m[5]: out.append(dict(name=m[1], since=time.mktime(time.strptime(m[5], "%Y-%m-%d %H:%M:%S"))))
        elif out: out[-1].update(code=int(m[2]), secs=int(m[3]), vram=int(m[4]))
    return out


def tail(d, n=14):
    """실패했을 때 보여 줄 기록의 끝부분 (진행 막대는 빼고)"""
    try: L = (d / "log.txt").read_text("utf-8", "replace").splitlines()
    except OSError: return []
    return [x[:200] for x in L if x.strip() and not re.search(r"\d%\|", x)][-n:]


def trouble(d, n=9):
    """다른 방법으로 대신한 단계들이 왜 멈췄는지: 실패한 단계마다 기록의 끝부분"""
    try: t = (d / "log.txt").read_text("utf-8", "replace")
    except OSError: return []
    out = []
    for m in re.finditer(r"^===== (\w+) \d{4}-.*?=====$(.*?)^===== \1 끝: 코드 (-?\d+)", t, re.M | re.S):
        if m[3] != "0": out += [f"({dict(STEPS).get(m[1], m[1])}, 코드 {m[3]})"] + [x[:200] for x in m[2].splitlines() if x.strip() and not re.search(r"\d%\|", x)][-n:]
    return out[-40:]


class Check:
    def __init__(self, studio, web, home):
        self.s, self.web = studio, web; self.file = home / "check.json"; self.times = home / "setup_times.txt"; self.lock = threading.RLock(); self.on = False; self.url = "http://localhost:8080/?check"
        try: self.st = json.loads(self.file.read_text())
        except (OSError, ValueError): self.st = None
        down = next((p for p in (Path.home() / "Downloads", Path.home() / "다운로드") if p.is_dir()), home); self.out = down / "직조공-시험결과.txt"

    def begin(self):
        with self.lock:
            if self.on: return
            self.on = True
            for f in (self.st or {}).get("films", []):                         # 지난 시험이 만든 세계만 새것으로 바꾼다
                if f["world"] in self.s.items and self.s.items[f["world"]]["title"].startswith("시험 "): self.s.remove(f["world"])
            L = json.loads((self.web / "examples/index.json").read_text()); films = ([x for x in L if not x.get("still")][:1] + [x for x in L if x.get("still")][:1] + [x for x in L if not x.get("still")][1:])[:2]; self.st = dict(started=time.time(), ended=None, gpu=gpu(), films=[], page={}, missing=self.s.missing())
            try: self.st["setup"] = [l.split("\t") for l in self.times.read_text().splitlines() if "\t" in l]
            except OSError: self.st["setup"] = []
            if not self.st["missing"]:
                for n, x in enumerate(films, 1):                               # 영상 한 편과 사진 한 장이면 모든 단계의 시간과 오류를 알 수 있다
                    src = self.web / "films" / f"{x['id']}.jpg" if x.get("still") else self.web / "examples" / x["id"] / "film.mp4"; j = self.s.add(f"시험 {n} · {x['title']}", src if src.exists() else self.web / "examples" / x["id"] / "poster.jpg"); self.st["films"].append(dict(id=x["id"], name=x["title"], world=j["id"])); self.s.start(j["id"], {})
            self.keep()
        threading.Thread(target=self.follow, daemon=True).start()

    def keep(self):
        try: self.file.write_text(json.dumps(self.st, ensure_ascii=False))
        except OSError: pass

    def quit(self):
        """그만하기: 아직 안 만든 것은 멈추고, 지금까지 잰 것으로 마무리한다"""
        for f in (self.st or {}).get("films", []):
            if f["world"] in self.s.items: self.s.halt(f["world"])
        if self.st: self.st["skip"] = True

    def seen(self, r):
        """화면이 직접 들어가 보고 잰 값"""
        with self.lock:
            if not self.st: return
            k = str(r.get("key", ""))[:40]; self.st["page"][k] = {a: r[a] for a in ("load", "fps", "low", "secs", "scale", "size", "gl", "errors", "note") if a in r}; self.keep()

    def rows(self):
        out = []
        for f in self.st["films"]:
            j = self.s.items.get(f["world"]); d = self.s.dir(f["world"]); L = steps(d); r = dict(id=f["id"], name=f["name"], world=f["world"], status=j["status"] if j else "gone", message=(j or {}).get("message", ""), error=(j or {}).get("error"), progress=(j or {}).get("progress") or 0, secs=(j or {}).get("seconds") or 0, steps=L, page=self.st["page"].get(f["world"]))
            r["vram"] = max([x.get("vram", 0) for x in L] or [0])
            if r["status"] == "failed": r["tail"] = tail(d)
            if r["status"] == "ready": r["note"] = self.s.note(j, d); r["tail"] = trouble(d) if j.get("skip") else []
            out.append(r)
        return out

    def view(self):
        with self.lock:
            if not self.st: return {"on": False}
            R = self.rows(); left = [r for r in R if r["status"] in ("queued", "running", "uploaded")]
            return dict(on=self.on, now=time.time(), started=self.st["started"], ended=self.st["ended"], gpu=self.st["gpu"], setup=self.st.get("setup", []), missing=self.st["missing"], rows=R, page=self.st["page"], made=not left, text=self.text(R), file=str(self.out))

    def text(self, R):
        """한 화면에 들어가는 결과표"""
        st = self.st; head = ["", *[k for _, k in STEPS], "전체", "최대 VRAM", "여는 시간", "화면 속도", "결과"]; T = [head]
        for r in R:
            t = {}
            for x in r["steps"]: k = "scene" if x["name"] == "mend" else x["name"]; t[k] = t.get(k, 0) + x.get("secs", 0)      # 가려진 곳 채우기는 배경에 더한다
            p = r["page"] or {}; word = {"ready": "정상", "failed": "오류", "stopped": "멈춤", "gone": "지워짐"}.get(r["status"], "만드는 중"); word = "화면 오류" if word == "정상" and p.get("errors") else "일부 대신함" if word == "정상" and r.get("tail") else word
            T.append([r["name"], *[clock(t[k]) if k in t else "-" for k, _ in STEPS], clock(r["secs"]) if r["secs"] else "-", f"{r['vram']} MiB" if r["vram"] else "-", f"{p['load']:.1f}초" if p.get("load") else "-", f"{p['fps']:.0f} FPS" if p.get("fps") else "-", word])
        n = [max(wide(r[i]) for r in T) for i in range(len(head))]; L = ["Frame to World 자동 시험  " + time.strftime("%Y-%m-%d %H:%M", time.localtime(st["started"])), st["gpu"] or "그래픽카드를 찾지 못했습니다", ""]
        L += ["  ".join([r[0] + " " * (n[0] - wide(r[0]))] + [pad(c, w) for c, w in zip(r[1:], n[1:])]) for r in T] + [""]; bad = 0
        for r in R:
            if r["status"] == "failed": bad += 1; L += [f"[오류] {r['name']}: {r['error']}", *["    " + x for x in r["tail"]], ""]
            elif r.get("tail"): bad += 1; L += [f"[대신함] {r['name']}: {r['note'] or '한 단계가 안 되어 다른 방법으로 완성했습니다.'}", *["    " + x for x in r["tail"]], ""]
            for e in (r["page"] or {}).get("errors") or []: bad += 1; L.append(f"[화면 오류] {r['name']}: {e}")
        for k, p in st["page"].items():
            if k == "done" or k in {r["world"] for r in R}: continue
            L.append(f"{p.get('note') or k}: " + ", ".join(x for x in (p.get("load") and f"{p['load']:.1f}초", p.get("fps") and f"{p['fps']:.0f} FPS") if x) + (f" ({p['size']})" if p.get("size") else ""))
            for e in p.get("errors") or []: bad += 1; L.append(f"[화면 오류] {p.get('note') or k}: {e}")
        if st.get("setup"): L.append("설치: " + ", ".join(f"{a} {clock(float(b))}" for a, b in st["setup"]))
        if st["missing"]: bad += 1; L.append("설치되지 않은 것: " + ", ".join(st["missing"]))
        busy = any(r["status"] in ("queued", "running", "uploaded") for r in R); took = (st["ended"] or time.time()) - st["started"]
        L += [f"{'지금까지' if busy or not st['ended'] else '시험 전체'} {clock(took)}, 오류 {bad}개"]; return "\n".join(L) + "\n"

    def follow(self):
        """만드는 동안 끝나는 단계마다 터미널에 한 줄씩, 끝나면 결과표를 적는다"""
        told = set(); quiet = time.time(); print("\n자동 시험을 시작합니다. 다른 일을 하셔도 되고, 이 창과 브라우저 창만 켜 두세요.", flush=True)
        while True:
            time.sleep(1); v = self.view(); r = next((r for r in v["rows"] if r["status"] == "running"), None)
            if r and time.time() - quiet > QUIET: quiet = time.time(); print(f"  ... {r['name']}: {r['message']} (시작한 지 {clock(v['now'] - v['started'])})", flush=True)      # 조용해서 멈춘 줄 아는 일이 없게
            for r in v["rows"]:
                for i, x in enumerate(r["steps"]):
                    k = (r["world"], i)
                    if "code" in x and k not in told:
                        told.add(k); quiet = time.time()
                        if x["name"] in dict(STEPS): print(f"  {r['name']}  {dict(STEPS)[x['name']]} {'끝' if not x['code'] else '멈춤(' + str(x['code']) + ')'}  {clock(x['secs'])}  최대 VRAM {x['vram']} MiB", flush=True)
            if v["made"]: break
        need = {r["world"] for r in v["rows"] if r["status"] == "ready"}; print("\n" + v["text"] + ("세계는 다 만들었습니다. 이제 브라우저 창이 세계마다 직접 들어가 화면 속도를 잽니다.\n" if need else ""), flush=True); self.write()
        quiet, had = time.time(), len(self.st["page"])
        for _ in range(12 * 3600):                                             # 화면이 꺼져 있었으면 사용자가 돌아올 때까지 기다린다
            if not need or "done" in self.st["page"] or self.st.get("skip"): break
            if len(self.st["page"]) != had: quiet, had = time.time(), len(self.st["page"])
            elif time.time() - quiet > 2 * QUIET: quiet = time.time(); print(f"  브라우저 창을 기다리고 있습니다. 안 열려 있으면 {self.url} 를 열어 주세요", flush=True)
            time.sleep(1)
        with self.lock: self.st["page"].pop("done", None); self.st["ended"] = time.time(); self.on = False; self.keep()
        self.write(); print("\n" + self.view()["text"] + f"\n같은 내용이 {self.out} 에 있습니다. 이 화면을 찍어 보내 주셔도 됩니다.\n", flush=True)

    def write(self):
        try: self.out.write_text(self.view()["text"], encoding="utf-8")
        except OSError as e: print("결과 파일을 쓰지 못했습니다:", e, flush=True)


def gpu():
    smi = shutil.which("nvidia-smi")
    if not smi: return ""
    try: n, m, v = [x.strip() for x in subprocess.run([smi, "--query-gpu=name,memory.total,driver_version", "--format=csv,noheader,nounits"], capture_output=True, text=True, timeout=8).stdout.splitlines()[0].split(",")]; return f"{n}, {m} MiB, 드라이버 {v}"
    except Exception: return ""
