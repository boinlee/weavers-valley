"""미리보기 도우미 (ActionMeshV2 venv에서 실행): 누른 곳에서 어디까지가 주인공으로 잡히는지 바로 알려 준다.
만드는 중에도 쓸 수 있게 그래픽카드는 쓰지 않는다.   python look.py <sam 폴더>
한 줄에 하나씩: {"image": base64 JPEG, "points": [[x,y],..]} -> {"lines": [[[x,y],..],..], "note": ".."}   (좌표는 모두 0~1)"""
import base64, json, os, sys

os.environ["CUDA_VISIBLE_DEVICES"] = ""; out = os.fdopen(os.dup(1), "w", encoding="utf-8"); os.dup2(2, 1)      # 라이브러리가 찍는 글이 답에 섞이지 않게
import cv2
import numpy as np
import torch
from step1_cut import Sam, tidy

torch.set_num_threads(min(8, os.cpu_count() or 4)); sam = Sam(sys.argv[1], "cpu")


def say(o): out.write(json.dumps(o, ensure_ascii=False) + "\n"); out.flush()


say({"ready": 1})
for line in sys.stdin:
    try:
        q = json.loads(line); im = cv2.imdecode(np.frombuffer(base64.b64decode(q["image"]), np.uint8), cv2.IMREAD_COLOR); h, w = im.shape[:2]
        m, score = sam.at(cv2.cvtColor(im, cv2.COLOR_BGR2RGB), q["points"]); m = tidy(m); con, _ = cv2.findContours(m.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
        area = float(m.mean()); edge = max(m[:, 0].mean(), m[:, -1].mean(), m[0].mean(), m[-1].mean())
        note = "너무 작아요. 더 크게 나온 장면이 좋아요." if area < .006 else "배경까지 골라진 것 같아요. 다시 골라 주세요." if area > .6 else "몸이 화면 밖으로 잘려 있어요. 온몸이 나온 장면이면 더 좋아요." if edge > .1 else ""
        say({"lines": [np.round(cv2.approxPolyDP(c, 1., True)[:, 0] / [w, h], 4).tolist() for c in con if len(c) > 12], "note": note, "score": round(score, 3), "area": round(area, 4)})
    except Exception as e: say({"error": f"{type(e).__name__}: {e}"})
