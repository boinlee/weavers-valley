"""어떤 형식의 영상이나 사진이든 브라우저와 다음 단계가 읽을 수 있는 것으로 (NUI venv에서 실행)
   python preview.py <파일> <나갈 폴더>      -> 사진이면 preview.jpg, 영상이면 preview.mp4 (앞쪽 15분, 가로 960까지)
이름의 확장자는 믿지 않고 내용을 본다. 아이폰의 HEIC와 HEVC, 움직이는 GIF와 WEBP, 투명한 PNG, 옆으로 누운 사진도 된다."""
import subprocess, sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

try:
    import pillow_heif; pillow_heif.register_heif_opener()
except ImportError: pass
Image.MAX_IMAGE_PIXELS = None


def still(src):
    """사진이면 RGB 그림, 아니면(여러 장이 이어진 그림도) None"""
    try:
        im = Image.open(src)
        if getattr(im, "n_frames", 1) > 1 and im.format in ("GIF", "WEBP", "PNG"): return None
        if im.format == "JPEG": im.draft("RGB", (4096, 4096))
        im = ImageOps.exif_transpose(im)
        if im.mode.startswith(("I", "F")): a = np.asarray(im).astype(np.float32); a = (a - a.min()) / max(1e-6, np.ptp(a)) * 255 if a.max() > 255 or a.dtype.kind == "f" else a; im = Image.fromarray(a.astype(np.uint8))
        if im.mode in ("RGBA", "LA", "PA") or "transparency" in im.info: a = im.convert("RGBA"); im = Image.new("RGBA", a.size, (236, 236, 236, 255)); im.alpha_composite(a)      # 투명한 곳은 밝은 회색 바탕
        im = im.convert("RGB"); k = min(1, 3072 / max(im.size)); return im.resize([max(1, round(v * k)) for v in im.size], Image.LANCZOS) if k < 1 else im
    except Exception: return None


def main():
    src, out = Path(sys.argv[1]), Path(sys.argv[2]); im = still(src)
    if im: t = out / "preview.tmp.jpg"; im.save(t, quality=94); t.replace(out / "preview.jpg"); return
    import imageio_ffmpeg
    t = out / "preview.tmp.mp4"; r = subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-y", "-loglevel", "error", "-i", str(src), "-t", "900", "-an", "-sn", "-vf", "scale='max(2,trunc(min(960,iw)/2)*2)':-2", "-c:v", "libx264", "-preset", "ultrafast", "-crf", "23", "-g", "12", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(t)], stdin=subprocess.DEVNULL, capture_output=True, text=True)
    if r.returncode or not t.exists() or t.stat().st_size < 400: t.unlink(missing_ok=True); print(r.stderr[-600:]); sys.exit(2)
    t.replace(out / "preview.mp4")


if __name__ == "__main__": main()
