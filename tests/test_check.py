"""The self-test (studio/check.py) with stand-in models: python tests/test_check.py <folder with stand-ins, see fake_ai.sh> [port]"""
import http.client, json, os, shutil, subprocess, sys, tempfile, time
from pathlib import Path
SRC = Path(sys.argv[1]); PORT = int(sys.argv[2]) if len(sys.argv) > 2 else 8071; ROOT = Path(__file__).resolve().parent.parent
def rq(m, p, b=None):
    c = http.client.HTTPConnection("127.0.0.1", PORT, timeout=30); c.request(m, p, b); r = c.getresponse(); d = json.loads(r.read()); c.close(); return d
def until(f, n=600):
    for _ in range(n):
        try: v = rq("GET", "/api/check")
        except OSError: time.sleep(.1); continue
        if f(v): return v
        time.sleep(.1)
    raise SystemExit("timeout " + json.dumps(v, ensure_ascii=False)[:600])
def serve(home, *a): (home / "Downloads").mkdir(exist_ok=True); return subprocess.Popen([sys.executable, str(ROOT / "studio/server.py"), str(PORT), *a], env={**os.environ, "HOME": str(home), "VALLEY_AI": str(home / "ai"), "PYTHONDONTWRITEBYTECODE": "1"}, stdout=open(home / "out.txt", "ab"), stderr=subprocess.STDOUT)
def ready(home, real=True):
    A = home / "ai"; A.mkdir(parents=True)
    if real:
        for d in ("NUI-Spatial-Studio", "ActionMeshV2", "assets", "models"): shutil.copytree(SRC / d, A / d, symlinks=True)
        for d in ("NUI-Spatial-Studio", "ActionMeshV2"): x = A / d / ".venv/bin/python"; shutil.copyfile(ROOT / "tests/fake_ai.sh", x); x.chmod(0o755)
    return A
films = json.loads((ROOT / "web/examples/index.json").read_text()); n = min(2, len(films))
with tempfile.TemporaryDirectory() as t:                               # started with --check, one film runs out of graphics memory twice, the rest goes on
    H = Path(t) / "a"; H.mkdir(); A = ready(H); (A / "oom").touch(); (A / "oom2").touch(); (A / "setup_times.txt").write_text("파일 풀기\t2\nNUI 검사\t91\n"); p = serve(H, "--check")
    try:
        v = until(lambda v: v.get("made")); R = v["rows"]; assert [r["status"] for r in R] == ["ready"] * n, json.dumps(R, ensure_ascii=False); assert v["on"] and "지어냈어요" in R[0]["note"] and any("out of memory" in x for x in R[0]["tail"]) and not R[1]["tail"], R[0]
        assert [x["name"] for x in R[0]["steps"]] == ["cut", "scene", "paint", "around", "early", *(["splat", "body"] if (A / "models/triposplat/vae/triposplat_vae_decoder_fp16.safetensors").exists() else ["character"]), "move", "move", "dress", "compose"] and [x["code"] for x in R[0]["steps"]][-4:] == [1, 1, 0, 0], R[0]["steps"]
        for r in R[1:]: rq("POST", "/api/check/seen", json.dumps(dict(key=r["world"], note=r["name"], load=1.5, fps=61.2, low=50, errors=[])))
        rq("POST", "/api/check/seen", json.dumps(dict(key="village", note="마을", fps=80, size="10x10", errors=["보기 오류"]))); rq("POST", "/api/check/seen", json.dumps(dict(key="done"))); v = until(lambda v: not v["on"]); T = (H / "Downloads/직조공-시험결과.txt").read_text(); assert v["ended"] and T == v["text"], T
        assert "61 FPS" in T and "1.5초" in T and "[대신함]" in T and "일부 대신함" in T and "보기 오류" in T and "오류 2개" in T and "NUI 검사 1분 31초" in T, T; out = (H / "out.txt").read_text(); assert "자동 시험을 시작합니다" in out and "오려 내기 끝" in out and T in out, out
        old = [r["world"] for r in R]; rq("POST", "/api/check/start"); time.sleep(1.2); rq("POST", "/api/check/stop"); v = until(lambda v: not v["on"]); assert v["ended"] and "stopped" in [r["status"] for r in v["rows"]], v["rows"]; W = [w["id"] for w in rq("GET", "/api/worlds")]; assert len(W) == n and not set(W) & set(old), W      # the earlier test worlds were replaced, not piled up
    finally: p.terminate(); p.wait()
    H = Path(t) / "b"; H.mkdir(); ready(H, False); p = serve(H, "--check")      # nothing installed: says so and stops
    try: v = until(lambda v: v.get("ended")); assert v["missing"] and not v["on"] and "설치되지 않은 것" in v["text"] and "오류 1개" in v["text"], v["text"]
    finally: p.terminate(); p.wait()
print("self-test: all checks passed")
