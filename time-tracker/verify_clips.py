"""Verify decoded alpha at native sizes and repair disconnected resampling debris."""
from concurrent.futures import ThreadPoolExecutor
import json
import subprocess
import sys

import imageio_ffmpeg
import numpy as np
from longniang import MASTER, ACTIONS, EXTRA, SIZES, WEB_SIZES, frame_width

sys.path.insert(0, str(MASTER.parent / "frame_tools"))
import cv2

FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()


def inspect(name, size, repair):
    path = MASTER / (f"{name}.webm" if size == 512 else f"{size}-{name}.webm")
    width = frame_width(name, size)
    pixels = width*size
    stride = 2*pixels + 2*((width+1)//2)*((size+1)//2)
    command = [FFMPEG, "-v", "error", "-xerror", "-threads", "1", "-c:v", "libvpx-vp9",
               "-i", str(path), "-pix_fmt", "yuva420p", "-f", "rawvideo", "pipe:1"]
    data = bytearray(subprocess.check_output(command, creationflags=subprocess.CREATE_NO_WINDOW))
    planes = np.frombuffer(data, np.uint8).reshape(-1, stride)
    masks = planes[:, -pixels:].reshape(-1, size, width)
    tiny = max(2, pixels//40000)
    changed = 0
    effects = 0
    for alpha in masks:
        # Discard pinpoints away from the silhouette, except for intentional
        # moving stars, impact lines and bubble highlights on small screens.
        for threshold in (80, 40):
            mask = (alpha >= threshold).astype(np.uint8)
            count, labels, stats, _ = cv2.connectedComponentsWithStats(mask)
            if count <= 2:
                continue
            for x,y,w,h,area in stats[1:]:
                if area > tiny:
                    continue
                if name == "spin" or (name == "bubbles" and x < width*.52) or (
                        name in ("tail","knock","18","13","20") and y < size*.9):
                    effects += 1
                    continue
                # Use only the affected neighbourhood, isolating the exact component.
                region = labels[y:y+h,x:x+w]
                local = alpha[y:y+h,x:x+w]
                ids = np.unique(region)
                for label in ids:
                    if label and stats[label,4] <= tiny:
                        local[region == label] = 0
                        changed += 1
    edge = (masks[:,0,:].max(axis=1) >= 80) | (masks[:,-1,:].max(axis=1) >= 80)
    edge |= (masks[:,:,0].max(axis=1) >= 80) | (masks[:,:,-1].max(axis=1) >= 80)
    if changed and repair:
        fps = 30 if name.startswith("move03") else 60 if name in EXTRA or name in ("spin","idle") else 24
        tmp = path.with_suffix(".verify.webm")
        encode = [FFMPEG, "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "yuva420p",
                  "-s", f"{width}x{size}", "-r", str(fps), "-i", "pipe:0", "-c:v", "libvpx-vp9",
                  "-lossless", "1", "-threads", "2", "-auto-alt-ref", "0", "-deadline", "realtime",
                  "-cpu-used", "7", str(tmp)]
        subprocess.run(encode, input=data, check=True, creationflags=subprocess.CREATE_NO_WINDOW)
        tmp.replace(path)
        del planes, masks, alpha, data
        return inspect(name, size, False)
    return dict(action=name, size=size, frames=len(masks), edges=int(edge.sum()),
                empty=int((masks.max(axis=(1,2))<80).sum()), debris=changed, effect_samples=effects)


if __name__ == "__main__":
    cv2.setNumThreads(1)
    results = []
    with ThreadPoolExecutor(3) as pool:
        for size in (*SIZES, *WEB_SIZES, 512):
            names = [name for name in (*ACTIONS,*EXTRA)
                     if size == 512 or (MASTER / f"{size}-{name}.webm").is_file()]
            if not names:
                continue
            rows = list(pool.map(lambda name: inspect(name, size, "--repair" in sys.argv),
                                 names))
            results.extend(rows)
            print(size, *(sum(item[k] for item in rows) for k in ("frames","edges","empty","debris")), flush=True)
            (MASTER.parent/"animation-check.json").write_text(json.dumps(results, indent=2))
