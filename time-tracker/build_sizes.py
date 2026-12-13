"""Create independent native-size variants from the HD master, never from another variant."""
from concurrent.futures import ThreadPoolExecutor
import subprocess
import imageio_ffmpeg

from longniang import ACTIONS, EXTRA, MASTER, SIZES, WEB_SIZES, frame_width


def variants(name):
    source = MASTER / (name + ".webm")
    for size in (*SIZES, *WEB_SIZES):
        output = MASTER / f"{size}-{name}.webm"
        if output.exists() and output.stat().st_mtime_ns > source.stat().st_mtime_ns:
            continue
        temp = output.with_suffix(".building.webm")
        cmd = [imageio_ffmpeg.get_ffmpeg_exe(), "-v", "error", "-y", "-threads", "2",
               "-c:v", "libvpx-vp9", "-i", str(source), "-an", "-filter_threads", "1",
               "-vf", f"scale={frame_width(name,size)}:{size}:flags=area+accurate_rnd,format=yuva420p",
               "-c:v", "libvpx-vp9", "-lossless", "1", "-auto-alt-ref", "0",
               "-threads", "2", "-deadline", "realtime", "-cpu-used", "7", str(temp)]
        subprocess.run(cmd, check=True, creationflags=subprocess.CREATE_NO_WINDOW)
        temp.replace(output)
    print(name, flush=True)


if __name__ == "__main__":
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(variants, (*ACTIONS, *EXTRA)))
