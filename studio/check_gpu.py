"""불러오기만 해도 그래픽카드를 확인한다. 절전에서 깨어난 뒤에는 가끔 사라지는데, 모르고 CPU로 돌리면 몇 시간이 걸린다.
(시험용: VALLEY_CPU=1 이면 그래픽카드 없이도 돈다)"""
import os, sys

import torch

if not torch.cuda.is_available() and not os.environ.get("VALLEY_CPU"):
    print("!!그래픽카드를 쓸 수 없어요. 노트북을 다시 시작한 뒤 이어서 하기를 눌러 주세요.", flush=True); sys.exit(2)
