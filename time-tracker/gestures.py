"""The rig uses 320-unit coordinates independently of the render resolution."""
from math import cos, sin, tau
from pathlib import Path
from PIL import Image
import cv2
import numpy as np

POSES = {name: ("idle", 0) for name in
         ("idle", "coding", "knock", "cat", "tail", "bubbles")}
POSES["stretch"] = ("08", 45)
POSES["spin"] = ("08", 45)
Y, X = np.indices((320, 320), dtype=np.float32)
INK = (73, 52, 107, 255)
LILAC = (198, 180, 236, 255)
CREAM = (255, 245, 227, 255)


def weight(x, y, w, h):
    return np.exp(-((X-x)/w)**2 - ((Y-y)/h)**2)


HEAD = np.clip((205-Y)/60, 0, 1)
WINGS = weight(55, 184, 48, 39) + weight(265, 184, 48, 39)
TAIL = weight(265, 238, 40, 39)
HAND = weight(125, 208, 23, 26)
HEM = weight(155, 252, 72, 25)


def ellipse(frame, x, y, w, h, color, width=-1):
    cv2.ellipse(frame, (round(x),round(y)), (round(w),round(h)), 0, 0, 360, color, width, cv2.LINE_AA)


def line(frame, points, color=INK, width=2):
    cv2.polylines(frame, [np.int32(points)], False, color, width, cv2.LINE_AA)


def prop(index, width):
    with Image.open(Path(__file__).with_name("dragon-props.png")) as atlas:
        half = atlas.width//2
        item = atlas.crop((index*half, 0, (index+1)*half, atlas.height))
        item = item.crop(item.getbbox())
        item.thumbnail((width, width), Image.Resampling.LANCZOS)
        return np.asarray(item)


CAT = prop(0, 89)
LAPTOP = prop(1, 121)


def draw_prop(frame, item, x, y):
    height, width = item.shape[:2]
    region = frame[y:y+height, x:x+width]
    region[:] = item


def spin(anchor, phase):
    side = anchor.shape[0]
    turn = phase * phase * (3 - 2 * phase)
    matrix = cv2.getRotationMatrix2D((side/2, side/2), -360*turn, .985 - .115*sin(tau*phase/2)**2 - .055*sin(tau*turn)**2)
    frame = cv2.warpAffine(anchor, matrix, (side, side), flags=cv2.INTER_CUBIC)
    for i in range(7):
        a = tau*(turn - i*.038)
        radius = (.44 - .007*i)*side
        x, y = side/2 + radius*cos(a), side/2 + radius*sin(a)
        length = round((10-i)*sin(tau*phase/2))
        if length > 1:
            line(frame, [(x-length,y),(x+length,y)], CREAM, 2)
            line(frame, [(x,y-length),(x,y+length)], LILAC, 2)
    return frame


def gesture(name, anchor, phase):
    angle = tau*phase
    lift = (1-cos(angle))*.5
    beat = sin(angle*3)
    dx = .9*sin(angle)*HEAD + 1.5*sin(angle*2)*HEM
    dy = -2.6*lift*HEAD + 2.2*sin(angle*2)*WINGS + 2*beat*TAIL
    if name == "tail":
        dy += TAIL*(13*beat-7)
        dx += TAIL*6*sin(angle*3+.5)
    elif name == "stretch":
        dy -= lift*(9*HEAD+13*WINGS+7*HEM)
        dx += 5*sin(angle)*HEAD
    elif name in ("cat","knock","coding"):
        dy += HEAD*lift*4
        dy += HAND*(10*beat if name!="coding" else 4*sin(angle*12))
        if name=="cat":
            dx += 9*beat*HAND
    elif name == "bubbles":
        dx -= HEAD*3*lift
    side = anchor.shape[0]
    scale = side / 320
    offsets = cv2.resize(np.dstack((dx,dy)), (side,side)) * scale
    offsets[:, :, 0] = np.arange(side) - offsets[:, :, 0]
    offsets[:, :, 1] = np.arange(side)[:, None] - offsets[:, :, 1]
    frame = cv2.remap(anchor, offsets, None, cv2.INTER_CUBIC)
    if name == "idle" or name == "stretch":
        return frame
    details = np.zeros((320,320,4), np.uint8)
    if name == "coding":
        draw_prop(details, LAPTOP, 100, 201)
        for i in range(3):
            ellipse(details, 124+i*5, 260, 1, 1, CREAM if (phase*18+i)%3 < 1 else INK)
    elif name == "cat":
        draw_prop(details, CAT, 75, round(207+beat))
        ellipse(details, 121+beat*9, 217, 9, 5, INK)
        ellipse(details, 121+beat*9, 216, 8, 4, (255,221,207,255))
    elif name == "knock":
        line(details,[(78,232),(179,232)],INK,7)
        line(details,[(78,231),(179,231)],LILAC,4)
        ellipse(details,125,213+10*beat,11,7,INK)
        ellipse(details,125,213+10*beat,9,5,(255,221,207,255))
        if beat>.6:
            line(details,[(102,220),(94,214)])
            line(details,[(147,220),(155,214)])
    elif name == "tail" and beat>.6:
        line(details,[(271,276),(283,281)],LILAC,3)
        line(details,[(265,281),(269,289)],INK)
    elif name == "bubbles":
        for j in range(5):
            u = (phase+j/5)%1
            x, y = 150-137*u, 156-95*u**4+4*sin(12*u)
            radius = 2+10*sin(u*3.14)
            ellipse(details,x,y,radius,radius,(132,127,217,255),2)
            ellipse(details,x-3,y-3,2,2,(255,255,255,255))
    fade = min(1, phase*12, (1-phase)*12)
    overlay = cv2.resize(details, (side,side), interpolation=cv2.INTER_CUBIC)
    alpha = overlay[:, :, 3:4].astype(np.float32) * (fade/255)
    frame[:, :, :3] = frame[:, :, :3]*(1-alpha) + overlay[:, :, :3]*alpha
    frame[:, :, 3] = np.maximum(frame[:, :, 3], overlay[:, :, 3]*fade)
    return frame
