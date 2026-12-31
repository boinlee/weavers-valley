"""Pick up to four distinct, chronological stops from the source video."""
import json
import sys
from pathlib import Path

from step1_cut import alike, play, readable, shots, small


def stops(video):
    candidates = []
    for start, end, _ in shots(video):
        duration = end - start
        if duration < .8:
            continue
        # A long continuous shot can also become a walk through several places.
        count = min(4, max(1, int(duration / 4)))
        for i in range(count):
            candidates.append(start + (i + .5) * duration / count)
    selected, seen = [], []
    for t in candidates:
        frame = next((get() for _, get in play(video, t, t + .4)), None)
        if frame is None:
            continue
        pic = small(frame)
        if all(alike(pic, prev) < .82 for prev in seen):
            selected.append(round(t, 3))
            seen.append(pic)
        if len(selected) == 4:
            break
    return selected


if __name__ == '__main__':
    job = Path(sys.argv[1])
    video, _ = readable(next(job.glob('video.*')), job, None)
    print(json.dumps(stops(video)), flush=True)
