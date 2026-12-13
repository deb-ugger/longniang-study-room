"""Render the local white-dragon clips. All poses share one transparent canvas."""
from concurrent.futures import ThreadPoolExecutor
from zipfile import ZipFile
import hashlib
import subprocess
import sys

import imageio_ffmpeg
import numpy as np
from longniang import ACTIONS, EXTRA, PACK, MASTER, SHA256, WIDE

CACHE = MASTER
sys.path.insert(0, str(CACHE.parent / "frame_tools"))
import cv2
from gestures import gesture, POSES, spin

FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
SIDE = 512
OUTLINE = (65, 46, 102)
KERNEL = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))


def matte(frame):
    # Suppress the original black floor matte and isolated keying residue.
    rgb = frame[:, :, :3].copy()
    alpha = frame[:, :, 3].copy()
    black = np.max(rgb, axis=2) < 30
    alpha[black & (alpha < 195)] = 0
    alpha[alpha < 18] = 0
    _, labels, stats, _ = cv2.connectedComponentsWithStats((alpha > 45).astype(np.uint8))
    keep = stats[:, cv2.CC_STAT_AREA] >= 20
    keep[0] = False
    alpha[cv2.dilate(keep[labels].astype(np.uint8), KERNEL) == 0] = 0
    # Rebuild the narrow key boundary in the ink palette. Keep interior colours.
    border = cv2.erode(alpha, KERNEL, iterations=2) < 190
    r, g, b = cv2.split(rgb)
    spill = (g > b) | (g > r.astype(np.int16)+8) | (b.astype(np.int16)-g > 80)
    tint = border & (spill | (alpha < 150))
    light = np.clip(rgb[tint].astype(np.int16).mean(axis=1), 60, 229)
    rgb[tint] = np.clip(light[:, None] + [-4, -14, 21], 0, 255)
    # Preserve translucent heart and wing tips. Sharpen only the opaque detail.
    detail = cv2.addWeighted(rgb, 1.42, cv2.GaussianBlur(rgb, (5, 5), .95), -.42, 0)
    rgb[~border] = detail[~border]
    return np.dstack((rgb, alpha))


def frames(source, index):
    selection = [] if index is None else ["-ss", str(index / 24), "-frames:v", "1"]
    cmd = [FFMPEG, "-loglevel", "error", "-threads", "2", "-c:v", "libvpx-vp9",
           "-i", "pipe:0", *selection, "-vf", f"format=rgba,scale={SIDE}:{SIDE}:flags=lanczos",
           "-pix_fmt", "rgba", "-f", "rawvideo", "pipe:1"]
    raw = subprocess.check_output(cmd, input=source)
    return np.frombuffer(raw, np.uint8).reshape(-1, SIDE, SIDE, 4)


def encode_frame(frame):
    # VP9 stores chroma at half resolution. Extend ink under transparent pixels
    # so invisible RGB cannot bleed green or black into the visible contour.
    frame[frame[:, :, 3] < 8, :3] = OUTLINE
    return frame.tobytes()


def clean_silhouette(frame, name):
    # Key spill can be fully opaque inside the curls. Discard only neutral
    # key colours bounded by purple ink, including enclosed negative spaces.
    rgb = frame[:, :, :3]
    r, g, b = cv2.split(rgb.astype(np.int16))
    alpha = frame[:, :, 3].copy()
    neutral = (r < 189) & (g > 75) & (b < r+9) & (g >= r-16) & (b < 185)
    neutral |= (g >= r-3) & (b < g+3) & (g > 60) & (g < 188)
    alpha[neutral] = 0
    # Follow the character outline from the exterior, including opaque grey
    # fragments stuck to a wing. Dark ink is the boundary of the flood.
    if name in ("move03left", "move03right", "landing", "idle06") or POSES.get(name, (None,))[0] == "idle":
        ink = (r < 123) & (g < 113) & (b > g+13) & (alpha > 60)
        barrier = cv2.morphologyEx(ink.astype(np.uint8), cv2.MORPH_CLOSE, KERNEL)
        distance = cv2.distanceTransform((alpha > 30).astype(np.uint8), cv2.DIST_L2, 3)
        debris = (distance < 13) & (barrier == 0) & (r < 200) & (g > 65) & (b < 210)
        outside = ((alpha < 30) | debris).astype(np.uint8)
        outside = np.pad(outside, 1, constant_values=1)
        cv2.floodFill(outside, None, (0, 0), 2)
        alpha[outside[1:-1, 1:-1] == 2] = 0
        if name == "idle06":
            # Only the original, partially keyed hearts are outside the face.
            yy, xx = np.ogrid[:SIDE, :SIDE]
            pink = (r > 176) & (r-g > 17) & (b > g+4)
            alpha[pink & (abs(xx-256)>110) & (yy<252)] = 0
    if name not in ("18", "13", "20"):
        _, labels, stats, _ = cv2.connectedComponentsWithStats((alpha > 66).astype(np.uint8))
        main = 1 + np.argmax(stats[1:, cv2.CC_STAT_AREA])
        alpha[cv2.dilate((labels == main).astype(np.uint8), KERNEL) == 0] = 0
    # Smooth partial coverage without allowing the hidden background colour
    # to contribute to the next resampling pass.
    edge = cv2.GaussianBlur(alpha, (5,5), .85)
    coverage = np.clip((edge.astype(np.float32)-28)*1.28, 0, 255).astype(np.uint8)
    if name == "idle06":
        # Tiny scraps of the old effect can remain attached by a one-pixel bridge.
        core = cv2.erode(coverage, KERNEL)
        _, labels, stats, _ = cv2.connectedComponentsWithStats((core > 100).astype(np.uint8))
        main = 1 + np.argmax(stats[1:, cv2.CC_STAT_AREA])
        coverage[cv2.dilate((labels == main).astype(np.uint8), KERNEL, iterations=3) == 0] = 0
    frame[:, :, 3] = coverage
    rgb[alpha < 36] = OUTLINE
    return frame


def complete_wings(frame):
    # Taper each open contour into the extra side margin. Infer the tip
    # direction from the neighbouring section of the same wing.
    pad = SIDE // 8
    wide = np.pad(frame, ((0,0),(pad,pad),(0,0)))
    for view in (wide, wide[:, ::-1]):
        hits = np.flatnonzero(view[:, pad, 3] > 80)
        for run in np.split(hits, np.flatnonzero(np.diff(hits)>2)+1):
            if len(run) < 2:
                continue
            top, bottom = int(run[0]), int(run[-1])
            thick = bottom-top+1
            mid = (top+bottom)/2
            inner = np.flatnonzero(view[:, pad+10, 3] > 100)
            inner = inner[np.abs(inner-mid) < thick+18]
            slope = np.clip((mid-inner.mean())/10, -1, 1) if len(inner) else 0
            length = min(pad-9, round(thick*1.25))
            for i in range(1, length+1):
                t = i/length
                center = mid+slope*i
                radius = .5*thick*(1-t)**.85
                lo = max(0, int(center-radius)-1)
                hi = min(SIDE, int(center+radius)+3)
                ys = np.arange(lo, hi)
                depth = radius - abs(ys-center)
                fill = np.clip((depth-1.5)/1.6, 0, 1)[:, None]
                colour = np.array(OUTLINE) + fill*(np.array([207,196,239])-OUTLINE)
                view[lo:hi, pad-i, :3] = colour
                view[lo:hi, pad-i, 3] = np.clip((depth+.8)*255,0,255)
    return wide


def hearts(frame, seconds):
    # Clean vector hearts replace the broken remnants of the source overlay.
    for i in range(6):
        t = (seconds-3.05-.16*(i//2))/1.9
        if not 0 < t < 1:
            continue
        x = 256 + (-1 if i%2 else 1)*(148 + 22*(i//2) + 17*t)
        y = 168 + 34*(i//2) - 115*t
        size = (21 - 4*(i//2))*np.sin(np.pi*t)**.55
        angle = np.linspace(0, 2*np.pi, 72)
        outline = np.column_stack((x+size*np.sin(angle)**3,
            y-size*(13*np.cos(angle)-5*np.cos(2*angle)-2*np.cos(3*angle)-np.cos(4*angle))/16))
        points = np.rint(outline*16).astype(np.int32)
        cv2.fillPoly(frame,[points],(255,198,224,255),cv2.LINE_AA,4)
        cv2.polylines(frame,[points],True,(151,93,145,255),2,cv2.LINE_AA,4)
    return frame


def polish(frame, name):
    """Clean the final alpha plane after warps, before video compression."""
    alpha = frame[:, :, 3].copy()
    # The ink in the source is purple. Eliminate green-screen spill on
    # boundary pixels without changing the light interior of the dress.
    r, g, b = cv2.split(frame[:, :, :3])
    green = (g > np.maximum(r, b)) & (alpha > 0)
    frame[green, 1] = np.maximum(r, b)[green]
    # Taper cut-off falling confetti and detached effects before the boundary.
    if name == "18":
        alpha[:26] = alpha[:26] * np.clip((np.arange(26)[:, None]-5)/20, 0, 1)
    _, labels, stats, _ = cv2.connectedComponentsWithStats((alpha >= 95).astype(np.uint8))
    keep = stats[:, cv2.CC_STAT_AREA] >= (14 if name in ("spin","bubbles","coding","tail","knock") else 46)
    keep[0] = False
    core = keep[labels].astype(np.uint8)
    # Suppress pinholes and one-pixel spurs without erasing the sharp wing tips.
    smoothed = cv2.medianBlur(core, 3)
    edge = cv2.GaussianBlur(smoothed.astype(np.float32), (5,5), .9)
    filtered = np.clip(edge*351-48, 0, 255)
    alpha = np.where(core == smoothed, .28*filtered + .72*alpha, filtered).astype(np.uint8)
    alpha[cv2.dilate(smoothed, KERNEL) == 0] = 0
    # Restore valid partial coverage on the interiors of translucent effects.
    interior = cv2.erode(core, KERNEL) > 0
    alpha[interior] = frame[:, :, 3][interior]
    # Keep the dark shoe outline, remove narrow vertical strips of the
    # original floor key that are still connected below the sole.
    if name in ("idle", "05", "01", "09", "13", "14", "18", "20",
                "coding", "knock", "cat", "tail", "bubbles"):
        center = alpha.shape[1] // 2
        foot = alpha[455:,center-48:center+48]
        opened = cv2.morphologyEx(foot, cv2.MORPH_OPEN, np.ones((1,9),np.uint8))
        foot[cv2.dilate(opened,KERNEL) < 50] = 0
    # A thin antialiased bridge can disappear at smaller sizes. Remove
    # subpixel islands *after* reconstruction, preserving intended effects.
    _, groups, info, _ = cv2.connectedComponentsWithStats((alpha >= 64).astype(np.uint8))
    valid = info[:, cv2.CC_STAT_AREA] >= 12
    valid[0] = False
    alpha[cv2.dilate(valid[groups].astype(np.uint8), KERNEL) == 0] = 0
    alpha[~valid[groups] & (groups != 0)] = 0
    frame[:, :, 3] = alpha
    return frame


def refine_anchor(frame):
    # At the reference pose the right boot has an attached remnant and both
    # edges of the right wing carry a notch. Fit the local ink outline once,
    # then animate this same subpixel contour throughout the entire cycle.
    for start, stop, low, high, upper, degree in [
        (253, 282, 466, 482, False, 2),
        (399, 449, 254, 315, True, 3),
    ]:
        alpha = frame[low:high, start:stop, 3]
        mask = alpha >= 128
        x = np.arange(stop-start)
        y = mask.argmax(axis=0) if upper else len(mask)-1-mask[::-1].argmax(axis=0)
        valid = mask.any(axis=0)
        for _ in range(3):
            fit = np.polynomial.Polynomial.fit(x[valid], y[valid], degree)(x)
            valid &= abs(y-fit)<2
        distance = (np.arange(len(mask))[:,None]-fit) * (1 if upper else -1)
        band = np.minimum(1, np.minimum((x+1)/5, (len(x)-x)/5))
        strength = band * (distance < 1.5)
        new_alpha = np.clip((distance+.5)*255,0,255)
        alpha[:] = alpha*(1-strength)+new_alpha*strength
        ink = frame[low:high,start:stop,:3]
        ink[(abs(distance)<1.1) & (strength>.5)] = OUTLINE
    # The first transition below the wing is its lower rim. The next one
    # belongs to the tail, so the fit must not use the lowest opaque pixel.
    columns = np.arange(407, 464)
    profile = np.polynomial.Polynomial.fit(
        [407,411,417,424,432,439,443,451,455,459,463],
        [319,317,316.5,317,319,322,324,330,334,338,343], 4)
    y = np.arange(306, 351)[:,None]
    distance = profile(columns) - y
    blend = np.clip(np.minimum(columns-407,463-columns)/5,0,1)
    mix = blend * (distance >= -8) * (distance <= 2)
    rim = frame[306:351,407:464]
    coverage = np.clip((distance+.5)*255,0,255)
    rim[:,:,3] = rim[:,:,3]*(1-mix) + coverage*mix
    rim[:,:,:3][(abs(distance)<1.6) & (mix>.4)] = OUTLINE
    return frame


def clean_book(frame, index, floor):
    # The glow's opaque grey backing is connected to the ink. Follow the
    # lower edges of the two covers as the book settles onto the floor.
    x = np.arange(103, 209)
    settle = np.clip((index-34)/11, 0, 1)
    edge = np.interp(x, [103,112,142,148,155,164,200,208],
                     [456,450,460,465,465,460,454,454]) - 3*settle
    y = np.arange(440, SIDE)[:,None]
    band = frame[440:,103:209]
    band[y > edge,3] = 0
    # Restore a fine line where the glow washed out the spine.
    line = (y >= edge-2) & (y <= edge) & (band[:,:,3] > 90)
    band[line,:3] = OUTLINE
    frame[458:,75:103,3] = 0
    if index >= 38:
        # Hair and sleeves rest on the floor here. Reject transient stars
        # that touch either outline and survive connected-component cleanup.
        for left, right in ((38,103), (209,302)):
            region = frame[445:,left:right,3]
            np.minimum(region, floor[:,left:right], out=region)
    return frame


def extend_tail(frame, name):
    # Continue only the cut contour, sampling the tail along each scanline.
    # Blend the new contour into the source *inside* the crop to avoid a seam.
    pad = SIDE//8
    wide = np.pad(frame, ((0,0),(pad,pad),(0,0)))
    x = pad+SIDE-1
    hits = np.flatnonzero(wide[:,x,3]>105)
    for run in np.split(hits,np.flatnonzero(np.diff(hits)>2)+1):
        if len(run)<2:
            continue
        top, bottom = int(run[0]), int(run[-1])
        span = bottom-top+1
        t = (run-top+.5)/span
        if name == "20":
            # Follow the angle of the original tip. Taper the last intact
            # cross section to a point with a continuous anti-aliased outline.
            ys = np.arange(top-45, bottom+46)
            prev = ys[wide[ys,x-16,3]>105]
            if not len(prev):
                continue
            mid = (top+bottom)/2
            slope = np.clip((mid-(prev[0]+prev[-1])/2)/16, -.75, .75)
            reach = min(42, span*1.3)
            center_in = int(mid-12*slope)
            color = wide[center_in-2:center_in+3,x-12:x-7,:3].mean(axis=(0,1))
            color = .65*color + .35*np.array([231,224,247])
            for dx in range(-3,int(reach)+1):
                center = mid+slope*dx
                depth = span*.5*(1-dx/reach)-abs(ys-center)
                fill = np.clip((depth-1)/1.5,0,1)[:,None]
                mix = min(1, (dx+4)/4)
                column = wide[ys,x+dx].astype(float)
                wide[ys,x+dx,:3] = (1-mix)*column[:,:3] + mix*(OUTLINE + fill*(color-OUTLINE))
                wide[ys,x+dx,3] = (1-mix)*column[:,3] + mix*np.clip((depth+.5)*255,0,255)
            continue
        profile = 4*t*(1-t)
        reach = min(34, span*span/350)
        ends = reach*profile
        colors = wide[run,x-10:x-3,:3].mean(axis=1)
        colors = cv2.GaussianBlur(colors[:,None,:],(1,7),1.3)[:,0]
        for dx in range(-5, int(reach)+2):
            depth = ends-dx
            fill = np.clip((depth-1.1)/1.7,0,1)[:,None]
            shade = np.clip((dx+2)/8,0,1)
            base = colors*(1-.22*shade) + np.array([180,163,214])*.22*shade
            rgb = OUTLINE + fill*(base-OUTLINE)
            blend = min(1,(dx+6)/4)
            wide[run,x+dx,:3] = wide[run,x+dx,:3]*(1-blend)+rgb*blend
            wide[run,x+dx,3] = np.clip((depth+.6)*255,0,255)
    return wide


def extend_hair(frame, index):
    # Reserve headroom during takeoff and close any open loop at the top.
    offset = round(20*np.clip(min((index-33)/15, (86-index)/17),0,1))
    if not offset:
        return frame
    hits = np.flatnonzero(frame[0,:,3] > 90)
    frame = np.pad(frame[:-offset],((offset,0),(0,0),(0,0)))
    if len(hits)>1:
        left, right = int(hits[0]), int(hits[-1])
        radius = min(5, max(2, (right-left)//6))
        center = ((left+right)//2,offset)
        axes = (max(1,(right-left)//2),radius)
        cv2.ellipse(frame,center,axes,0,180,360,(225,217,246,255),-1,cv2.LINE_AA)
        cv2.ellipse(frame,center,axes,0,180,360,(*OUTLINE,255),2,cv2.LINE_AA)
    return frame


def prepare(name, images, fps):
    if name == "idle03":
        # The original return motion loses most of the tail beyond the canvas.
        # Retrace the intact entrance from the resting pose at the midpoint.
        mid = len(images)//2
        source = images
        floor = np.median(source[41:73,445:,:,3], axis=0).astype(np.uint8)
        floor = cv2.dilate(floor, KERNEL)
        images = (source[min(i, 2*mid-i)] for i in range(2*mid+1))
    for i, image in enumerate(images):
        if name == "idle03" and 31 <= min(i, 2*mid-i):
            image = clean_book(image.copy(), min(i, 2*mid-i), floor)
        frame = clean_silhouette(matte(image), name)
        if name == "idle06":
            frame = hearts(frame, i/fps)
        if name == "move03left":
            frame = extend_hair(frame, i)
        if name in ("idle03", "idle04", "20"):
            frame = extend_tail(frame, name)
        elif name in WIDE:
            frame = complete_wings(frame)
        yield frame


def render(name, force=False):
    target = CACHE / (name + ".webm")
    if target.exists() and not force:
        return
    pose, index = POSES.get(name, (name, None))
    with ZipFile(PACK) as archive:
        entry = next(e for e in archive.namelist() if e.endswith("/" + pose + ".webm"))
        images = frames(archive.read(entry), index)
    fps = 30 if name.startswith("move03") else 24
    if index is not None:
        fps = 60
        anchor = clean_silhouette(matte(images[0]), name)
        if pose == "idle":
            anchor = refine_anchor(anchor)
        if name == "spin":
            images = (spin(anchor, i/191) for i in range(192))
        else:
            images = (gesture(name, anchor, i/240) for i in range(240))
    else:
        images = prepare(name, images, fps)
    temp = target.with_suffix(".tmp.webm")
    cmd = [FFMPEG, "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgba",
           "-s", f"{640 if name in WIDE else SIDE}x{SIDE}", "-r", str(fps), "-i", "pipe:0", "-pix_fmt", "yuva420p",
           "-c:v", "libvpx-vp9", "-auto-alt-ref", "0", "-threads", "3", "-deadline", "realtime",
           "-cpu-used", "4", "-crf", "8", "-b:v", "0", str(temp)]
    with subprocess.Popen(cmd, stdin=subprocess.PIPE) as encoder:
        for frame in images:
            encoder.stdin.write(encode_frame(polish(frame,name)))
        encoder.stdin.close()
        if encoder.wait():
            raise RuntimeError(name)
    temp.replace(target)
    print(name, flush=True)


if __name__ == "__main__":
    CACHE.mkdir(exist_ok=True)
    with PACK.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != SHA256:
            raise RuntimeError("Invalid animation pack")
    cv2.setNumThreads(1)
    with ThreadPoolExecutor(3) as pool:
        actions = (*ACTIONS, *EXTRA)
        requested = sys.argv[1:]
        if set(requested) - set(actions):
            raise SystemExit("Unknown animation name")
        list(pool.map(lambda action: render(action, force=bool(requested)), requested or actions))
