"""web/examples/*/info.json -> web/examples/index.json (첫 화면의 예시 목록)"""
import json
from pathlib import Path

E = Path(__file__).resolve().parent.parent / "web/examples"; order = ["llama", "penguin", "dog", "hen", "chick", "ice", "rabbit", "bird", "reef"]; L = []
for d in sorted((p.parent for p in E.glob("*/info.json")), key=lambda d: order.index(d.name) if d.name in order else 99):
    i = json.loads((d / "info.json").read_text()); L.append(dict(id=d.name, title=i["title"], fov=i["fov"], at=i["at"], still=bool(i.get("still")), around=(d / "around.json").exists(), ring=(d / "ring.json").exists(), bytes=sum((d / f).stat().st_size for f in ("info.json", "scene.json", "hero.json", "around.json", "ring.json") if (d / f).exists())))
(E / "index.json").write_text(json.dumps(L, ensure_ascii=False, indent=1)); print([x["id"] for x in L], round(sum(x["bytes"] for x in L) / 1e6, 1), "MB")
