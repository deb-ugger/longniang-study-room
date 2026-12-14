"""Monitor-local fullscreen detection using the visible Windows stacking order."""
import ctypes
from ctypes import wintypes

import win32api
import win32con
import win32gui
import win32process
import pywintypes
import psutil

_dwm = ctypes.windll.dwmapi.DwmGetWindowAttribute
_dwm.argtypes = [wintypes.HWND, wintypes.DWORD, ctypes.c_void_p, wintypes.DWORD]
_set_dpi = ctypes.windll.user32.SetThreadDpiAwarenessContext
_set_dpi.argtypes = [ctypes.c_void_p]
_set_dpi.restype = ctypes.c_void_p
PER_MONITOR_AWARE_V2 = -4
SHELL = {"Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd"}


def restore_pet_layer(hwnd, pid, applied_screens):
    """Repair only the authenticated Electron child's visible pet, never activate it."""
    if not isinstance(hwnd, int) or not 0 < hwnd <= 0xffffffff:
        return
    try:
        if win32process.GetWindowThreadProcessId(hwnd)[1] != pid:
            return
        style = win32gui.GetWindowLong(hwnd, win32con.GWL_EXSTYLE)
        if style & win32con.WS_EX_TOPMOST:
            return
        if (not win32gui.IsWindowVisible(hwnd) or win32gui.IsIconic(hwnd)
                or win32gui.GetClassName(hwnd) != "Chrome_WidgetWin_1"
                or win32gui.GetWindowText(hwnd) != "龙娘自习室 · 桌宠"):
            return
        # Do not raise a stale, still-unclipped window during a fullscreen transition.
        if fullscreen_areas(pid) != applied_screens:
            return
        flags = (win32con.SWP_ASYNCWINDOWPOS | win32con.SWP_NOMOVE | win32con.SWP_NOSIZE
                 | win32con.SWP_NOACTIVATE | win32con.SWP_NOOWNERZORDER)
        win32gui.SetWindowPos(hwnd, win32con.HWND_TOPMOST, 0, 0, 0, 0, flags)
    except pywintypes.error:
        # Window destruction can race the check during shutdown or restart.
        return


def fullscreen_areas(exclude_pid):
    # DWM and the Electron pet use physical pixels. Query monitor and
    # client bounds in the same coordinate space, even on mixed-DPI screens.
    previous = _set_dpi(PER_MONITOR_AWARE_V2)
    try:
        return _physical_fullscreen_areas(exclude_pid)
    finally:
        if previous:
            _set_dpi(previous)


def _physical_fullscreen_areas(exclude_pid):
    monitors = [tuple(rect) for _,_,rect in win32api.EnumDisplayMonitors()]
    covered = []
    undecided = set(monitors)

    def inspect(hwnd, _):
        if not undecided or not win32gui.IsWindowVisible(hwnd) or win32gui.IsIconic(hwnd):
            return
        try:
            pid = win32process.GetWindowThreadProcessId(hwnd)[1]
            if pid == exclude_pid:
                return
            cls = win32gui.GetClassName(hwnd)
            if cls in SHELL:
                return
            if cls in ("Windows.UI.Core.CoreWindow", "CEF-OSC-WIDGET") and psutil.Process(pid).name().lower() in (
                    "textinputhost.exe", "nvidia overlay.exe"):
                return
            style = win32gui.GetWindowLong(hwnd, win32con.GWL_EXSTYLE)
            if style & win32con.WS_EX_TRANSPARENT:
                return
            cloaked = wintypes.DWORD()
            if _dwm(hwnd,14,ctypes.byref(cloaked),ctypes.sizeof(cloaked)) == 0 and cloaked.value:
                return
            frame = wintypes.RECT()
            if _dwm(hwnd,9,ctypes.byref(frame),ctypes.sizeof(frame)) == 0:
                x,y,r,b = frame.left,frame.top,frame.right,frame.bottom
            else:
                x,y,r,b = win32gui.GetWindowRect(hwnd)
            for screen in list(undecided):
                left,top,right,bottom = screen
                if x<=left+1 and y<=top+1 and r>=right-1 and b>=bottom-1:
                    # A maximized decorated window may cover an auto-hidden taskbar.
                    cx,cy = win32gui.ClientToScreen(hwnd,(0,0))
                    if cy<=top+1 and cx<=left+1:
                        covered.append(screen)
                    undecided.remove(screen)
                elif (hwnd == win32gui.GetForegroundWindow() and
                      left <= (x+r)/2 < right and top <= (y+b)/2 < bottom):
                    undecided.remove(screen)
        except (pywintypes.error, psutil.Error):
            return

    win32gui.EnumWindows(inspect, None)
    return sorted(covered)
