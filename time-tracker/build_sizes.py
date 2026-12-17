"""Create independent native-size variants from the HD master, never from another variant."""
from concurrent.futures import ThreadPoolExecutor
import argparse
from pathlib import Path
import subprocess
import tempfile
import imageio_ffmpeg

from longniang import ACTIONS, EXTRA, MASTER, CLIPS, REQUIRED, VARIANT_SIZES, frame_width


def variants(name, sizes=None):
    source = MASTER / (name + ".webm")
    for size in VARIANT_SIZES:
        if (size, name) not in REQUIRED and (not sizes or size not in sizes):
            continue
        output = MASTER / f"{size}-{name}.webm"
        if output.exists() and output.stat().st_mtime_ns >= source.stat().st_mtime_ns:
            continue
        with tempfile.TemporaryDirectory(dir=MASTER) as folder:
            encode(source, Path(folder) / output.name, name, size)
            (Path(folder) / output.name).replace(output)
        print(output.name, flush=True)


def encode(source, temp, name, size):
    cmd = [imageio_ffmpeg.get_ffmpeg_exe(), "-v", "error", "-y", "-threads", "2",
           "-c:v", "libvpx-vp9", "-i", str(source), "-an", "-filter_threads", "1",
           "-vf", f"scale={frame_width(name,size)}:{size}:flags=area+accurate_rnd,format=yuva420p",
           "-c:v", "libvpx-vp9", "-lossless", "1", "-auto-alt-ref", "0",
           "-threads", "2", "-deadline", "realtime", "-cpu-used", "7", str(temp)]
    subprocess.run(cmd, check=True, creationflags=subprocess.CREATE_NO_WINDOW)


def clean(sizes):
    # Only remove named optional variants. Never glob-delete user assets,
    # master clips, unknown files, or a different file staged in dist_prod.
    for size in sizes:
        for name in (*ACTIONS, *EXTRA):
            master = MASTER / f"{name}.webm"
            cached = MASTER / f"{size}-{name}.webm"
            if (size, name) in REQUIRED or not master.is_file() or not cached.is_file():
                continue
            if cached.is_symlink() or cached.samefile(master):
                continue
            staged = CLIPS / cached.name
            if staged.is_file() and staged.samefile(cached):
                staged.unlink()
            cached.unlink()
            print("removed", cached.name, flush=True)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description="默认仅补齐菜单、提醒和主界面的必需尺寸。")
    group = cli.add_mutually_exclusive_group()
    group.add_argument("--size", nargs="+", type=int, choices=VARIANT_SIZES, help="额外缓存的像素尺寸")
    group.add_argument("--all", action="store_true", help="选择全部尺寸")
    cli.add_argument("--clean", action="store_true", help="仅删除所选的可选尺寸，保留母版和必需尺寸")
    args = cli.parse_args()
    selected = VARIANT_SIZES if args.all else args.size
    if args.clean:
        if not selected:
            cli.error("--clean 需要 --size 或 --all")
        clean(set(selected))
    else:
        with ThreadPoolExecutor(4) as pool:
            list(pool.map(lambda name: variants(name, selected), (*ACTIONS, *EXTRA)))
