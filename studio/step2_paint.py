"""2단계 뒤 (1): 영상에 안 나온 옆, 뒤, 하늘, 발밑을 이어 그려 사방 360도 그림으로 (NUI venv에서 실행)
   python step2_paint.py <작업폴더> <NUI폴더> <그림 모델 폴더> [--behind]
--behind는 배경을 3D로 펴기 전에: 주인공이 끝까지 가리고 있어 어떤 순간에도 안 보인 곳을 둘레와 이어지게 그려 plate.png를 고친다 (사진은 언제나 그렇다)
입력 plate_full.png scene/camera.json    출력 around/pano.png around/paint.json
그림 모델(Stable Diffusion 1.5 inpainting + LCM)이 앞 화면에서 시작해 옆으로 조금씩 돌아가며 그린다. 앞서 그린 것을 보면서 그리므로 한 바퀴가 이어진다.
모델이 없거나 어느 방향이 실패하면 그 자리에는 배경을 좌우로 뒤집어 이은 그림이 남는다."""
import argparse, json, math, os, sys, time, traceback, warnings
from pathlib import Path

import check_gpu  # noqa: F401
import cv2
import numpy as np
import panorama as Q

warnings.filterwarnings("ignore"); os.environ.setdefault("HF_HUB_OFFLINE", "1")
#       이름, yaw, pitch, 시야각, 원래 바탕에서 얼마나 자유롭게 그릴지
VIEWS = [("앞", 0, 0, 95, .82), ("오른쪽", 60, 0, 95, .86), ("왼쪽", -60, 0, 95, .86), ("오른쪽 뒤", 120, 0, 95, .77), ("왼쪽 뒤", -120, 0, 95, .77), ("뒤", 180, 0, 95, .77)]      # 뒤로 갈수록 앞 화면이 안 보이므로, 뒤집어 이은 바탕을 조금 더 따른다
SIDE = 512; STEPS = int(os.environ.get("PAINT_STEPS", 8))
MEDIUM = {"photo": ["a photograph"], "cg": ["a 3D animated movie still", "a stop motion film still", "a 3D rendered scene"], "drawn": ["a 2D cartoon", "an anime background painting", "a watercolor painting", "an oil painting", "a pencil drawing"]}
KIND = {"photo": ["a photograph", "a real photo", "a photo taken with a camera", "a real life photograph of an animal", "a nature photograph", "a photo from a phone", "a DSLR photo"],
        "cg": ["a 3D animated movie still", "a 3D rendered scene", "a computer animated cartoon", "a Pixar style 3D character", "a CGI render", "a cartoon character in an animated film", "a 3D render of a toy", "an animated movie screenshot"],
        "drawn": ["an oil painting on canvas", "a watercolor painting", "a pencil drawing", "an anime drawing", "a 2D cartoon illustration", "a hand drawn picture", "a colorful painting"]}
PLACE = ["a sandy desert with a wooden fence", "a sandy desert", "rocky canyon", "a snowy mountain landscape", "an icy glacier with snow", "a frozen lake", "a green meadow with flowers", "a grassy field under a big sky", "a forest with tall trees", "a dense jungle", "a forest path", "a backyard with a wooden deck and a fence", "a garden with bushes and flowers", "a farm with a barn", "a park with trees and a lawn", "a playground",
         "a coral reef under water", "deep blue ocean under water", "a sandy sea floor under water", "a beach by the ocean", "a river bank", "a lake with mountains", "a city street with buildings", "a street in a small town", "an old village street", "a road through the countryside", "a parking lot", "a rooftop over a city", "a cozy living room", "a bedroom", "a kitchen", "a room with white walls", "a studio with a plain backdrop", "an office", "a classroom", "a shop", "a restaurant", "a stage with lights", "a gym", "a hallway", "a museum hall", "a castle courtyard", "a cave", "outer space with stars", "clouds in the sky", "a swimming pool", "a sports field", "tree branches with green leaves", "a construction site", "a factory", "a bridge over water", "a train station", "farmland with crops", "a volcanic landscape", "a swamp"]
GROUND = ["sand", "green grass", "tall grass and wild flowers", "wooden planks", "snow", "smooth ice", "water", "stone pavement", "asphalt", "a carpet", "a wooden floor", "tiles", "bare soil", "fallen leaves", "corals and sand", "rocks", "concrete", "clouds", "moss", "a white floor"]
ABOVE = ["a clear blue sky", "a blue sky with white clouds", "an overcast grey sky", "a pale hazy sky", "a sunset sky with orange clouds", "a starry night sky", "tree leaves and branches", "an indoor ceiling", "a water surface seen from below with light rays", "dark blue deep water", "a plain wall", "a dark background"]
ROOMS = {"a cozy living room", "a bedroom", "a kitchen", "a room with white walls", "a studio with a plain backdrop", "an office", "a classroom", "a shop", "a restaurant", "a stage with lights", "a gym", "a hallway", "a museum hall", "a cave", "a factory", "a train station", "outer space with stars", "a swimming pool"}; ROOF = {"an indoor ceiling", "a plain wall", "a dark background"}      # 바깥에는 천장이나 벽을 그리지 않게
IN = ["a photo taken indoors", "inside a house", "a room in a home", "indoors with furniture", "inside a building"]; OUT = ["a photo taken outdoors", "outside in nature", "a garden or a park", "outdoors under the sky", "a street outside"]
EITHER = {"a cave", "outer space with stars", "a swimming pool", "a stage with lights", "a factory", "a train station"}; FLOOR = {"a carpet", "a wooden floor", "tiles", "a white floor"}      # 안팎 어디에나 / 방 안에만 있는 바닥
LIVE = ["an animal lying on the ground", "a dog", "a cat", "a pig", "a bird", "a person", "a cartoon character", "a human face", "a hand", "a doll or a toy figure", "a creature"]
STILL = ["a wooden floor", "a wall", "a fence", "grass", "trees", "the sky", "clouds", "a building", "a rock", "sand", "snow", "water", "a plant", "a piece of furniture", "a playground", "a shadow on the floor", "an empty landscape", "a blurred background", "a mountain", "a ball"]
WATER = {"a coral reef under water", "deep blue ocean under water", "a sandy sea floor under water", "a water surface seen from below with light rays", "dark blue deep water", "blue underwater light"}
SWIM = ["a fish", "a shark", "a whale or a dolphin", "a sea turtle swimming", "a jellyfish or an octopus", "a seahorse"]; WALK = ["a dog", "a cat", "a bird", "a chicken", "a rabbit", "a horse or a llama", "a person", "a doll", "a car", "a robot", "a tree", "a flower", "a butterfly", "a dinosaur or a dragon", "a cup", "a chair", "a snowman", "a monkey", "a bear"]
TEXT = ["printed text", "words and letters", "a line of text", "a title written in letters", "a watermark text", "a caption"]
PLAIN = ["a fence", "wooden posts", "grass", "a row of plants", "rocks", "snow on the ground", "a flock of birds", "windows of a building", "branches and leaves", "flowers in a field", "a wall", "the horizon with mountains", "clouds in the sky", "a wooden floor", "waves on water", "a road", "lamps on a ceiling", "a railing"]
LIGHT = ["bright daylight", "soft morning light", "golden evening light", "night light", "overcast light", "warm indoor light", "blue underwater light", "soft even light"]      # 물건 이름(램프, 스튜디오 조명)을 쓰면 그 물건이 그려진다
AVOID = "people, person, man, woman, hands, fingers, animal, character, face, text, letters, watermark, logo, frame, border, collage, split screen, blurry, low quality"


def say(s): print("::" + s, flush=True)


class Eye:
    """CLIP: 그림이 어떤 곳인지 낱말로 고르고, 새로 그린 그림이 원래 그림과 어울리는지 본다"""
    def __init__(s, folder, dev):
        import torch
        from transformers import CLIPModel, CLIPProcessor
        s.sea = 0.; s.t, s.dev, s.m, s.p = torch, dev, CLIPModel.from_pretrained(folder, local_files_only=True).to(dev).eval(), CLIPProcessor.from_pretrained(folder, local_files_only=True)
    def see(s, ims):
        from PIL import Image
        with s.t.no_grad(): f = s.m.get_image_features(**s.p(images=[Image.fromarray(i[..., ::-1]) for i in ims], return_tensors="pt").to(s.dev)); return (f / f.norm(dim=-1, keepdim=True)).float().cpu().numpy()
    def read(s, words):
        with s.t.no_grad(): f = s.m.get_text_features(**s.p(text=words, return_tensors="pt", padding=True).to(s.dev)); return (f / f.norm(dim=-1, keepdim=True)).float().cpu().numpy()
    def alive(s, im, know):
        """새로 그린 자리에 동물이나 사람이 끼었는지 (0~1). 여러 크기의 창으로 훑는다. 끼어든 동물은 0.99, 풍경만 있을 때는 0.5 아래였다"""
        h, w_ = im.shape[:2]; C = []
        for k in (.28, .42):
            w = int(min(h, w_) * k); at = lambda n: np.linspace(0, n - w, int(round((n / w - 1) * 2)) + 1).astype(int); C += [im[y:y + w, x:x + w] for y in at(h) for x in at(w_) if (know[y:y + w, x:x + w] < .5).mean() > .35]
        if not C: return 0.
        if not hasattr(s, "words"): s.words = s.read(["a picture of " + w for w in LIVE + STILL])
        v = np.concatenate([s.see(C[i:i + 32]) for i in range(0, len(C), 32)]) @ s.words.T * 100; p = np.exp(v - v.max(1, keepdims=True)); return float((p[:, :len(LIVE)].sum(1) / p.sum(1)).max())
    def written(s, im, box):
        """그 자리가 글자인지 (0~1). 진짜로 글자가 적힌 곳은 1.00, 울타리나 풀은 0.77 아래였다"""
        H, W = im.shape[:2]; C = []
        for x, y, w, h in box:
            e, n = int(1.6 * h) + 6, w + 2 * int(max(.2 * w, h)); x0 = int(np.clip(x + w // 2 - n // 2, 0, max(0, W - n))); c = im[max(0, y + h // 2 - e):y + h // 2 + e, x0:x0 + n]; n = max(c.shape[:2]); q = np.full((n, n, 3), np.median(c.reshape(-1, 3), 0).astype(np.uint8), np.uint8); a, b = (n - c.shape[0]) // 2, (n - c.shape[1]) // 2; q[a:a + c.shape[0], b:b + c.shape[1]] = c; C.append(q)
        v = s.see(C) @ s.read(["a picture of " + q for q in TEXT + PLAIN]).T * 100; p = np.exp(v - v.max(1, keepdims=True)); return p[:, :len(TEXT)].sum(1) / p.sum(1)
    def pick(s, f, words, form="{}"): v = s.read([form.format(w) for w in words]) @ f + [s.sea * (w in WATER) for w in words]; return [words[i] for i in np.argsort(-v)], np.sort(v)[::-1]


def hero(J):
    """주인공만 흰 바탕에 오려 낸 그림. 배경만으로는 알기 어려운 곳(바닷속 모래와 사막)을 가르는 데 쓴다"""
    a, m = cv2.imread(str(J / "ref.png")), cv2.imread(str(J / "mask.png"), 0)
    if a is None or m is None: return None
    m = cv2.resize(m, a.shape[1::-1]) > 127; y, x = np.where(m)
    if len(y) < 400: return None
    a[~m] = 255; a = a[y.min():y.max() + 1, x.min():x.max() + 1]; h, w = a.shape[:2]; n = max(h, w); o = np.full((n, n, 3), 255, np.uint8); o[(n - h) // 2:(n - h) // 2 + h, (n - w) // 2:(n - w) // 2 + w] = a; return o      # 흰 네모 안에: CLIP은 긴 그림의 양 끝을 잘라 낸다


def medium(eye, im):
    """진짜 사진인지, 3D 애니메이션인지, 손그림인지. 낱말 하나로 고르면 뒤가 흐린 진짜 사진을 애니메이션으로 보곤 해서, 여러 말의 평균으로 가른다 (시험한 24장을 모두 맞혔다)"""
    f = eye.see([im])[0]; k = max(KIND, key=lambda k: float((eye.read(KIND[k]) @ f).mean()))
    if k == "photo" and np.quantile(cv2.cvtColor(im, cv2.COLOR_BGR2HSV)[..., 1], .95) < 26: return "a black and white photograph"
    return eye.pick(f, MEDIUM[k], "{} of a scene")[0][0]


def describe(eye, im, who=None, near=None):
    """near: 주인공 둘레를 그대로 오려 낸 그림. 사진인지 애니메이션인지는 배경보다 주인공에서 잘 드러난다"""
    if who is not None: v = eye.read(["a picture of " + w for w in SWIM + WALK]) @ eye.see([who])[0] * 100; p = np.exp(v - v.max()); eye.sea = .03 * float(p[:len(SWIM)].sum() / p.sum() > .7)
    h, w = im.shape[:2]; f = eye.see([im, im[: h // 2], im[h // 2:]] + ([] if near is None else [near])); g = np.mean(f[[0] + [3] * (near is not None)], 0); room = not eye.sea and float((eye.read(IN) @ g).mean() - (eye.read(OUT) @ g).mean()) > -.015      # 바깥 그림은 모두 -.023 아래, 방 안은 0 근처였다
    places, v = eye.pick(f[0], [p for p in PLACE if eye.sea or p in EITHER or (p in ROOMS) == room], "a picture of {}"); place = places[0] + (f", {places[1]}" if v[1] > v[0] - .0115 and not room else "")      # 뒤가 흐린 사진은 곳을 헷갈리기 쉬우니 안인지 밖인지부터 가른다
    return dict(medium=medium(eye, im if near is None else near), place=place, ground=eye.pick(f[2], [w for w in GROUND if (w in FLOOR or w in ("concrete", "wooden planks")) == room or not room and w not in FLOOR], "a picture of the ground covered with {}")[0][0], above=eye.pick(f[1], [w for w in ABOVE if (w in ROOF if room else places[0] in ROOMS or w not in ROOF)], "a picture of {}")[0][0], light=eye.pick(f[0], LIGHT, "a scene in {}")[0][0])


def words(d, pitch):
    return f"{d['medium']} of {d['place']}, {d['ground']} on the ground, {d['above']}, {d['light']}, wide empty background scenery, nobody, detailed"


class Sharpen:
    """작은 그림을 네 배로 또렷하게 (Real-ESRGAN의 작은 모델 realesr-general-x4v3, BSD-3)"""
    def __init__(s, path, dev, half):
        import torch
        from torch import nn
        s.t, s.dev, s.half = torch, dev, half; L = [nn.Conv2d(3, 64, 3, 1, 1), nn.PReLU(64)]
        for _ in range(32): L += [nn.Conv2d(64, 64, 3, 1, 1), nn.PReLU(64)]
        L.append(nn.Conv2d(64, 48, 3, 1, 1)); d = torch.load(path, map_location="cpu", weights_only=True); s.net = nn.Sequential(*L); s.net.load_state_dict({k.removeprefix("body."): v for k, v in d.get("params", d).items()}); s.net = s.net.to(dev).eval(); s.net = s.net.half() if half else s.net
    def __call__(s, im, size):
        F = s.t.nn.functional; x = s.t.from_numpy(im[..., ::-1].copy()).to(s.dev).permute(2, 0, 1)[None].float() / 255; x = x.half() if s.half else x
        with s.t.no_grad(): y = F.pixel_shuffle(s.net(x), 4) + F.interpolate(x, scale_factor=4, mode="nearest")
        return cv2.resize((y[0].float().clamp(0, 1).permute(1, 2, 0).cpu().numpy()[..., ::-1] * 255).round().astype(np.uint8), size, interpolation=cv2.INTER_AREA)


class Painter:
    def __init__(s, sd, folder, dev):
        import torch
        from diffusers import AutoencoderKL, LCMScheduler, StableDiffusionInpaintPipeline, UNet2DConditionModel
        from diffusers.pipelines.stable_diffusion.safety_checker import StableDiffusionSafetyChecker
        from transformers import CLIPImageProcessor, CLIPTextModel, CLIPTokenizer
        s.t, s.dev = torch, dev; dt = torch.float16 if dev == "cuda" else torch.float32; k = dict(local_files_only=True, torch_dtype=dt); safe = (sd / "safety_checker/config.json").exists()
        s.p = StableDiffusionInpaintPipeline(vae=AutoencoderKL.from_pretrained(sd / "vae", **k), text_encoder=CLIPTextModel.from_pretrained(sd / "text_encoder", **k), tokenizer=CLIPTokenizer.from_pretrained(sd / "tokenizer", local_files_only=True), unet=UNet2DConditionModel.from_pretrained(folder / "unet", variant="fp16", **k), scheduler=LCMScheduler.from_pretrained(sd, subfolder="scheduler", local_files_only=True),
                                                safety_checker=StableDiffusionSafetyChecker.from_pretrained(sd / "safety_checker", **k) if safe else None, feature_extractor=CLIPImageProcessor.from_pretrained(sd / "feature_extractor", local_files_only=True) if safe else None, requires_safety_checker=False)
        s.p.load_lora_weights(str(folder), weight_name="lcm.safetensors"); s.p.fuse_lora(); s.p.unload_lora_weights(); s.p.to(dev); s.p.set_progress_bar_config(disable=True); s.p.enable_vae_slicing(); s.up = Sharpen(folder / "realesr-general-x4v3.pth", dev, dev == "cuda") if (folder / "realesr-general-x4v3.pth").exists() else None
    def draw(s, rgb, know, text, strength, seed, big):
        """know가 0인 곳을 그린다. big: 돌려줄 크기 (한 변 또는 (너비, 높이))"""
        from PIL import Image
        big = big if isinstance(big, tuple) else (big, big)
        r = s.p(prompt=text, negative_prompt=AVOID, image=Image.fromarray(rgb[..., ::-1]), mask_image=Image.fromarray((know < .5).astype(np.uint8) * 255), width=rgb.shape[1], height=rgb.shape[0], num_inference_steps=STEPS, strength=strength, guidance_scale=1.5, generator=s.t.Generator().manual_seed(seed))
        if r.nsfw_content_detected and any(r.nsfw_content_detected): return None
        o = np.array(r.images[0])[..., ::-1].copy(); return s.up(o, big) if s.up else cv2.resize(o, big, interpolation=cv2.INTER_CUBIC)


def letters(im):
    """그림 모델이 하늘이나 벽에 적어 넣은 가짜 글자(제목, 워터마크)로 보이는 자리들 (x, y, 너비, 높이): 잔잔한 바탕에 비슷한 굵기의 획이 한 줄로 늘어선 곳"""
    h, w = im.shape[:2]; k = 1024 / max(h, w); a = cv2.resize(im, (round(w * k), round(h * k)), interpolation=cv2.INTER_AREA if k < 1 else cv2.INTER_CUBIC); g = cv2.cvtColor(a, cv2.COLOR_BGR2GRAY); B = (np.abs(g.astype(np.float32) - cv2.medianBlur(g, 25).astype(np.float32)) > 26).astype(np.uint8); out = []
    n, _, st, _ = cv2.connectedComponentsWithStats(cv2.morphologyEx(B, cv2.MORPH_CLOSE, np.ones((5, 29), np.uint8)))
    for x, y, u, v, _ in st[1:]:
        if not (9 <= v <= 80 and u >= 2.4 * v and u >= 48): continue
        t = B[y:y + v, x:x + u]; runs = float(((t[:, 1:] == 1) & (t[:, :-1] == 0)).sum(1).max()); r = B[max(0, y - 16):y + v + 16, max(0, x - 16):x + u + 16]; around = (r.sum() - t.sum()) / max(r.size - t.size, 1)
        if runs >= 5 and .25 * v < u / runs < 2.2 * v and .08 < t.mean() < .75 and around < .05: out.append(tuple(int(round(q / k)) for q in (x, y, u, v)))
    return out


def wipe(eye, im, know):
    """새로 그린 자리(know가 0)에 적힌 가짜 글자를 둘레의 색으로 메워 지운다"""
    try:
        box = [b for b in letters(im) if know[b[1]:b[1] + b[3], b[0]:b[0] + b[2]].mean() < .5]; box = [b for b, p in zip(box, eye.written(im, box)) if p > .9] if box and eye else []
        if not box: return im
        m = np.zeros(im.shape[:2], np.uint8)
        for x, y, w, h in box: e = max(6, h // 2 + 2); m[max(0, y - e):y + h + e, max(0, x - e):x + w + e] = 255
        print(f"그림에 적힌 가짜 글자를 지웁니다: {len(box)}줄", flush=True); a = cv2.inpaint(im, m, 9, cv2.INPAINT_TELEA); k = cv2.GaussianBlur(m, (0, 0), 3)[..., None] / 255.; return (a * (1 - k) + cv2.GaussianBlur(a, (0, 0), 5) * k).astype(np.uint8)
    except Exception: traceback.print_exc(); return im


def start(J):
    """영상 화면은 그대로 두고 둘레를 뒤집어 이은 360도 그림"""
    im = cv2.imread(str(J / "plate_full.png")); fov = math.radians(json.loads((J / "scene/camera.json").read_text())["fov_y"]); P, f, half = Q.close(im, fov); h, w = im.shape[:2]; k = np.zeros((h, w), np.float32); e = max(3, w // 256); k[e:-e, e:-e] = 1; P.put(Q.View(w, h, f), im, k); return P, im, half


def cut(im, know):
    """새로 그린 자리가 칼로 자른 듯 세로로 갈라졌는지 (0~1): 위에서 아래까지 같은 자리에서 갑자기 색이 바뀌는 세로줄이 있는 줄의 비율. 갈라진 그림은 1.0, 기둥이나 나무가 있는 그림은 0.6 아래였다"""
    n = 512; a = cv2.GaussianBlur(cv2.resize(im, (n, n), interpolation=cv2.INTER_AREA), (0, 0), 1).astype(np.float32); new = (cv2.resize(know, (n, n), interpolation=cv2.INTER_AREA)[:, 1:-2] < .5).astype(np.float32); G = np.abs(a[:, 3:] - a[:, :-3]).max(-1); side = (cv2.blur(G, (33, 1)) * 33 - cv2.blur(G, (9, 1)) * 9) / 24
    hit = cv2.dilate((G > 2.2 * side + 2.5).astype(np.float32), np.ones((1, 3))) * cv2.dilate(new, np.ones((1, 9))); v = hit.sum(0) / np.maximum(cv2.dilate(new, np.ones((1, 9))).sum(0), n * .4); return float(v[14:-14].max())


def poles(P, roof=False, n=1024, fov=128):
    """발밑과 머리 위: 똑바로 내려다보거나 올려다본 화면에서는 땅과 하늘의 무늬가 어디서나 같은 크기라, 둘레에 이미 있는 것으로 메울 수 있다 (step1_cut.py의 메우기: 매끈하면 부드럽게, 무늬가 있으면 조각으로).
    그림 모델은 이 두 방향에 엉뚱한 것(해, 신발, 글자)을 그리곤 한다. 옆으로 그린 그림들의 위아래 끝도 덜 믿을 만해서 5도쯤 더 메운다.
    바깥(roof가 아닐 때)의 머리 위는 부드럽게만 잇는다. 조각으로 메우면 옆 건물의 창틀이나 지붕이 하늘에 떠 있게 된다"""
    from step1_cut import mend, soft
    for pitch in (-90, 90):
        v = Q.square(n, fov, 0, pitch); im, know = P.see(v), P.see(v, P.know); hole = cv2.dilate((know < .6).astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (81, 81))) > 0
        if hole.any() and not hole.all(): a = mend(im, hole) if pitch < 0 or roof else soft(im, hole).clip(0, 255).astype(np.uint8); P.put(v, a, np.clip(cv2.GaussianBlur(hole.astype(np.float32), (0, 0), 10) * 2, 0, 1))


def behind(J, nui, models):
    """주인공이 가리고 있던 자리. 다른 순간에도 안 보였으니 step1의 메우기는 둘레를 흐리게 이은 것뿐이다. 거기를 그림 모델로 그린다. 없던 동물이 또 그려지면 버리고, 끝내 마땅한 것이 없으면 메운 그대로 둔다"""
    import torch
    im, hole = cv2.imread(str(J / "plate.png")), cv2.imread(str(J / "hole.png"), 0)
    if im is None or hole is None or (hole > 127).mean() < .006: print("가려진 곳이 거의 없습니다"); return
    say("주인공 뒤에 가려진 곳을 채우고 있어요"); h, w = im.shape[:2]; hole = cv2.dilate((hole > 127).astype(np.uint8), np.ones((max(3, w // 160),) * 2, np.uint8)); ys, xs = np.where(hole > 0); y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1; side = max(1.75 * max(y1 - y0, x1 - x0), 320)
    def span(a, b, n): c = (a + b) / 2; m = min(n, max(side, b - a)); a = int(np.clip(c - m / 2, 0, n - m)); return a, int(a + m)      # 둘레를 넉넉히 함께 보여 준다
    y0, y1 = span(y0, y1, h); x0, x1 = span(x0, x1, w); H, W = y1 - y0, x1 - x0; k = math.sqrt(SIDE * SIDE * 1.15 / (H * W)); size = tuple(int(np.clip(round(v * k / 64), 5, 12)) * 64 for v in (W, H)); part = im[y0:y1, x0:x1]; K = 1 - hole[y0:y1, x0:x1].astype(np.float32); small, know = cv2.resize(part, size, interpolation=cv2.INTER_AREA), cv2.resize(K, size, interpolation=cv2.INTER_AREA)
    dev = "cuda" if torch.cuda.is_available() else "cpu"; torch.set_num_threads(max(1, os.cpu_count() or 4)); eye = Eye(nui / "checkpoints/eval-clip", dev); d = describe(eye, im, hero(J), cv2.imread(str(J / "ref.png"))); like = eye.read(["a picture of " + d["place"], "a blurry smeared picture"]); print("고른 낱말:", d, flush=True); paint = Painter(nui / "checkpoints/sd15", models, dev); best = None; tries = 4 if dev == "cuda" else 1
    for n in range(tries + 4):
        a = paint.draw(small, (know > .95).astype(np.float32), words(d, 0), 1., 40 + n, (W, H))
        if a is None: print("안전 검사에 걸려 다시 그립니다", flush=True); continue
        a = wipe(eye, a, K); live, split = eye.alive(a, K), cut(a, K); print(f"그림 {n + 1}: 동물이나 사람 {live:.2f}, 갈라짐 {split:.2f}", flush=True)
        if live > .7 or split > .8: continue
        a = Q.match(a, part, K, min(H, W)); ring = (cv2.dilate(1 - K, np.ones((max(9, W // 9),) * 2)) > 0) & (K > .5); fine = lambda v: float(np.abs(v.astype(np.float32) - cv2.GaussianBlur(v, (0, 0), 2).astype(np.float32))[ring].mean()); want = fine(part) * 1.12 + .05      # 둘레가 흐린 사진이면 그린 것도 그만큼 흐리게
        for s in (0, .7, 1., 1.4, 1.9, 2.6, 3.5):
            b = cv2.GaussianBlur(a, (0, 0), s) if s else a
            if fine(b) <= want: break
        q = float(eye.see([np.where(K[..., None] > .5, part, b)])[0] @ (like[0] - like[1]))      # 그 장소답고 뭉개지지 않은 것
        if best is None or q > best[0]: best = (q, b)
        if n + 1 >= tries: break
    if best is None: print("마땅한 그림이 없어 메운 그대로 둡니다", flush=True); return
    m = cv2.GaussianBlur(1 - K, (0, 0), max(1., w / 640))[..., None]; m = np.where(K[..., None] < .5, np.maximum(m, .5), m); cv2.imwrite(str(J / "plate_mend.png"), im); im = im.copy(); im[y0:y1, x0:x1] = (part * (1 - m) + best[1] * m).clip(0, 255).astype(np.uint8); cv2.imwrite(str(J / "plate.png"), im); print(f"가려진 곳을 그려 넣었습니다 ({W}x{H}, 점수 {best[0]:.3f})", flush=True)


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("job", type=Path); ap.add_argument("nui", type=Path); ap.add_argument("models", type=Path); ap.add_argument("--behind", action="store_true"); o = ap.parse_args(); J = o.job.resolve()
    if o.behind: return behind(J, o.nui, o.models)
    out = J / "around"; out.mkdir(exist_ok=True); say("화면 밖 풍경을 준비하고 있어요")
    P, im, half = start(J); real = P.know.copy(); less = lambda a: cv2.resize(a, (P.w // 2, P.h // 2), interpolation=cv2.INTER_AREA); base = less(P.rgb); report = dict(half=half, views=[], painted=False); cv2.imwrite(str(out / "copy.jpg"), P.rgb, [cv2.IMWRITE_JPEG_QUALITY, 88])
    if not (o.models / "unet/diffusion_pytorch_model.fp16.safetensors").exists() and not os.environ.get("PAINT_KEEP"):
        report["why"] = "그림 모델이 없어 원본 배경을 이어 붙였습니다."
        cv2.imwrite(str(out / "pano.png"), P.rgb, [cv2.IMWRITE_PNG_COMPRESSION, 3])
        (out / "paint.json").write_text(json.dumps(report, ensure_ascii=False))
        print("!!" + report["why"], flush=True)
        sys.exit(1)  # optional step, recorded in job.skip just like a failed paint
    try:
        import torch
        dev = "cuda" if torch.cuda.is_available() else "cpu"; torch.set_num_threads(max(1, os.cpu_count() or 4)); eye = None; d = dict(medium="a picture", place="the same place", ground="the same ground", above="the same sky", light="the same light")
        try: eye = Eye(o.nui / "checkpoints/eval-clip", dev); d = describe(eye, im, hero(J), cv2.imread(str(J / "ref.png"))); home = eye.see([im] + [im[y:y + im.shape[0] // 2, x:x + im.shape[1] // 2] for y in (0, im.shape[0] // 2) for x in (0, im.shape[1] // 2)])
        except Exception: traceback.print_exc()
        spot = eye.read(["a picture of " + d["place"]])[0] if eye else None; own = float(home[0] @ spot) if eye else 0.      # 영상이 그 장소다운 정도
        report["words"] = d; print("고른 낱말:", d, flush=True); keep = os.environ.get("PAINT_KEEP"); done = keep and all((out / f"raw{i}.png").exists() for i in range(len(VIEWS))); paint = None if done else Painter(o.nui / "checkpoints/sd15", o.models, dev); tries = int(os.environ.get("PAINT_TRIES", 3 if dev == "cuda" else 1)); big = 2 * SIDE
        for i, (name, yaw, pitch, fov, strength) in enumerate(VIEWS):
            say(f"화면 밖 풍경을 그리고 있어요: {name} ({i + 1}/{len(VIEWS)})"); t = time.time(); v = Q.square(SIDE, fov, yaw, pitch); V = Q.square(big, fov, yaw, pitch); rgb, know = P.see(v), P.see(v, P.know)
            if (know < .5).mean() < .01: continue
            if i: rgb = np.where(know[..., None] > .5, rgb, Q.Pano(P.w // 2, Q.extend(less(P.rgb), less(P.know), base)).see(v))      # 밑그림은 이미 그린 곳에서 그대로 이어지게 한다. 경계에 선이 있으면 모델이 그 선을 벽 모서리처럼 살려 그린다
            best = None; raw = out / f"raw{i}.png"
            if keep and raw.exists(): best = (0., wipe(eye, cv2.imread(str(raw)), P.see(V, P.know)))
            for n in range(tries + 3 if best is None else 0):                      # 여러 장 그려 원래 그림과 가장 잘 어울리고 그 장소다운 것을 쓴다. 없던 동물이나 사람이 끼어들거나, 갈라지거나, 장소와 동떨어진 그림(마당인데 콘크리트 다리 밑)은 버린다
                a = paint.draw(rgb, know, words(d, pitch), strength, 7 + 100 * i + n, big)
                if a is None: print(f"{name}: 안전 검사에 걸려 다시 그립니다", flush=True); continue
                K = P.see(V, P.know); a = wipe(eye, a, K); live = eye.alive(a, K) if eye else 0.; split = cut(a, K); f = eye.see([a])[0] if eye else None; odd = max(0., own - float(f @ spot)) if eye else 0.; q = (float((home @ f).max()) - 1.5 * odd if eye else 0.) - (2 * live if live > .7 else 0) - (2 * split if split > .8 else 0) - (1 if odd > .06 else 0)
                if live > .7: print(f"{name}: 없던 동물이나 사람이 끼어들어({live:.2f}) 다시 그립니다", flush=True)
                if split > .8: print(f"{name}: 그림이 세로로 갈라져({split:.2f}) 다시 그립니다", flush=True)
                if odd > .06: print(f"{name}: 장소와 동떨어져({odd:.3f}) 다시 그립니다", flush=True)
                if best is None or q > best[0]: best = (q, a)
                if n + 1 >= tries and best[0] > 0: break
            skipped = best is None
            if skipped: best = (0., cv2.resize(rgb, (big, big), interpolation=cv2.INTER_CUBIC))      # 이 방향은 그리지 못했다: 이어 붙인 밑그림을 그대로 쓴다
            if keep and not skipped: cv2.imwrite(str(raw), best[1])
            old, K, R = P.see(V), P.see(V, P.know), P.see(V, real); a, w = Q.merge(Q.match(best[1], old, K), old, K, R); t_ = np.minimum(np.arange(big), np.arange(big)[::-1]) / big; edge = np.minimum(*np.meshgrid(t_, t_)); P.put(V, a, w * np.clip((edge - .004) / .03, 0, 1), (edge > .045).astype(np.float32))      # 화면 가장자리의 띠는 다음 방향을 그릴 때 다시 그린다
            report["views"].append(dict(name=name, like=round(best[0], 3), seconds=round(time.time() - t, 1), **(dict(skipped=True) if skipped else {}))); print(report["views"][-1], flush=True)
        report["painted"] = True
    except Exception as e: traceback.print_exc(); report["why"] = f"{type(e).__name__}: {e}"
    if report["painted"]:
        try: say("발밑과 하늘을 이어 붙이고 있어요"); cv2.imwrite(str(out / "know.png"), (P.know * 255).astype(np.uint8)); poles(P, d["above"] in ROOF)
        except Exception: traceback.print_exc()
    cv2.imwrite(str(out / "pano.png"), P.rgb, [cv2.IMWRITE_PNG_COMPRESSION, 3]); (out / "paint.json").write_text(json.dumps(report, ensure_ascii=False)); say("화면 밖 풍경을 준비했어요")
    if not report["painted"]: sys.exit(f"그림 모델 없이 배경을 뒤집어 이었습니다. {report.get('why')}")      # 결과는 남기되, 서버가 알고 다시 해 보거나 목록에 적게 한다


if __name__ == "__main__": main()
