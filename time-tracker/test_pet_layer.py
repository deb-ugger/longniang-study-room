"""Windows pet layer regression checks. Run with python -m unittest test_pet_layer."""
import unittest
from unittest.mock import patch

import win32con
import fullscreen


class PetLayerTests(unittest.TestCase):
    def setUp(self):
        def mock(name):
            target = patch.object(fullscreen, name)
            self.addCleanup(target.stop)
            return target.start()

        self.gui = mock("win32gui")
        self.process = mock("win32process")
        self.screens = mock("fullscreen_areas")
        self.process.GetWindowThreadProcessId.return_value = (1, 73)
        self.gui.GetWindowLong.return_value = 0
        self.gui.IsWindowVisible.return_value = True
        self.gui.IsIconic.return_value = False
        self.gui.GetClassName.return_value = "Chrome_WidgetWin_1"
        self.gui.GetWindowText.return_value = "龙娘自习室 · 桌宠"
        self.screens.return_value = []

    def test_repairs_without_activation_or_geometry_change(self):
        other_screen = [(1920, 0, 3840, 1080)]
        self.screens.return_value = other_screen
        fullscreen.restore_pet_layer(42, 73, other_screen)
        flags = (win32con.SWP_ASYNCWINDOWPOS | win32con.SWP_NOMOVE | win32con.SWP_NOSIZE
                 | win32con.SWP_NOACTIVATE | win32con.SWP_NOOWNERZORDER)
        self.gui.SetWindowPos.assert_called_once_with(42, win32con.HWND_TOPMOST, 0, 0, 0, 0, flags)

    def test_does_not_reorder_healthy_window(self):
        self.gui.GetWindowLong.return_value = win32con.WS_EX_TOPMOST
        fullscreen.restore_pet_layer(42, 73, [])
        self.gui.SetWindowPos.assert_not_called()
        self.screens.assert_not_called()

    def test_ignores_other_windows_and_stale_state(self):
        for method, value in (
            (self.process.GetWindowThreadProcessId, (1, 74)),
            (self.gui.GetWindowText, "龙娘自习室"),
            (self.gui.GetClassName, "OtherWindow"),
            (self.gui.IsWindowVisible, False),
            (self.gui.IsIconic, True),
            (self.screens, [(0, 0, 1920, 1080)]),
        ):
            with self.subTest(method=method):
                original = method.return_value
                method.return_value = value
                fullscreen.restore_pet_layer(42, 73, [])
                method.return_value = original
                self.gui.SetWindowPos.assert_not_called()
