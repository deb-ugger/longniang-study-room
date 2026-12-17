"""Stage the local transparent assets and read one control-window portrait."""
import shutil
from pathlib import Path
import subprocess
import tempfile


ROOT = Path(__file__).resolve().parent
PACK = ROOT / "dist_study_data" / "pet.zip"
CLIPS = ROOT / "dist_prod/static/images"
SHA256 = "4b636bf1e92a82a798b01be09cbd658cbfc46c548dd1a38acee31368b9c78580"
SIZES = (120, 150, 180, 225, 270, 320)
WEB_SIZES = (100, 134, 160, 200, 240, 300, 375, 400, 450)
MASTER = PACK.parent / "dragon-r4"
WIDE = {"move03left", "move03right", "landing", "18", "idle03", "idle04", "20"}


def frame_width(action, size):
    return size + 2*round(size/8) if action in WIDE else size

EXTRA = {"coding": "写代码", "tail": "用龙尾拍打地面", "knock": "原地敲击桌面互动",
         "stretch": "超大伸懒腰", "cat": "撸猫", "bubbles": "龙息吐泡泡特效"}
ACTIONS = ("idle", "spin", "idle03", "idle04", "idle06", "drag", "landing", "move03left", "move03right",
           "work04", "01", "05", "08", "09", "13", "14", "18", "20")
VARIANT_SIZES = (*SIZES, *WEB_SIZES)
# These consumers load videos directly, outside the dual-buffer player.
REQUIRED = {(120, "01"), (375, "idle03"), *((160, name) for name in ("knock", "tail", "09", "13", "14"))}


def stage_clip(source, target):
    if target.is_file() and target.stat().st_mtime_ns == source.stat().st_mtime_ns:
        return
    with tempfile.TemporaryDirectory(dir=target.parent) as folder:
        temp = Path(folder) / target.name
        try:
            temp.hardlink_to(source)
        except OSError:
            shutil.copy2(source, temp)
        temp.replace(target)


def install_clips():
    CLIPS.mkdir(parents=True, exist_ok=True)
    available = {path.name for path in MASTER.glob("*.webm")}
    for name in (*ACTIONS, *EXTRA):
        master = MASTER / f"{name}.webm"
        if master.name not in available:
            raise RuntimeError(f"缺少动画 {master.name}，请先运行 python smooth_clips.py")
        stage_clip(master, CLIPS / master.name)
        for size in VARIANT_SIZES:
            filename = f"{size}-{name}.webm"
            if filename in available:
                stage_clip(MASTER / filename, CLIPS / filename)
            elif (size, name) in REQUIRED:
                stage_clip(master, CLIPS / filename)


def portrait():
    import imageio_ffmpeg
    from PIL import Image

    size = 134
    source = MASTER / f"{size}-idle.webm"
    if not source.exists():
        source = MASTER / "idle.webm"
    command = [imageio_ffmpeg.get_ffmpeg_exe(), "-v", "error", "-c:v", "libvpx-vp9",
               "-i", str(source), "-frames:v", "1", "-vf", f"scale={size}:{size}",
               "-pix_fmt", "rgba", "-f", "rawvideo", "pipe:1"]
    pixels = subprocess.check_output(command, creationflags=subprocess.CREATE_NO_WINDOW, timeout=10)
    return Image.frombytes("RGBA", (size, size), pixels)
