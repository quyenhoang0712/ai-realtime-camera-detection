import sys
import unittest
from contextlib import redirect_stderr, redirect_stdout
from io import StringIO
from unittest.mock import Mock, patch

import cv2
import numpy as np

import _paths  # noqa: F401
import main
from hand_tracking import HandTrackingSummary


class TestCameraApplication(unittest.TestCase):
    def test_invalid_cli_values_are_rejected(self):
        for option, value in (
            ("--conf", "nan"),
            ("--iou", "1.1"),
            ("--imgsz", "-32"),
            ("--width", "0"),
            ("--height", "0"),
            ("--camera", "-1"),
        ):
            with self.subTest(option=option, value=value), patch.object(sys, "argv", ["main.py", option, value]):
                with redirect_stderr(StringIO()), self.assertRaises(SystemExit) as error:
                    main.parse_args()
                self.assertEqual(error.exception.code, 2)

    def test_camera_and_tracker_are_released_on_failure(self):
        for window_error in (None, RuntimeError("window creation failed")):
            with self.subTest(window_error=window_error):
                cap = Mock()
                cap.read.return_value = (True, np.empty((0, 0, 3), dtype=np.uint8))
                tracker = Mock()
                with (
                    patch.object(sys, "argv", ["main.py", "--device", "cpu"]),
                    patch.multiple(main, load_yolo_model=Mock(return_value=(Mock(), "yolo11n.pt")),
                                   HandTracker=Mock(return_value=tracker), open_webcam=Mock(return_value=cap)),
                    patch.multiple(cv2, namedWindow=Mock(side_effect=window_error),
                                   getWindowProperty=Mock(return_value=1), destroyAllWindows=Mock(),
                                   waitKey=Mock(return_value=-1)),
                    redirect_stdout(StringIO()),
                    redirect_stderr(StringIO()) as stderr,
                ):
                    self.assertEqual(main.main(), 1)
                cap.release.assert_called_once()
                tracker.close.assert_called_once()
                self.assertIn("window creation failed" if window_error else "Mất kết nối với webcam", stderr.getvalue())

    def test_closed_cocoa_window_is_detected(self):
        error = cv2.error("NULL window")
        error.code = cv2.Error.StsNullPtr
        with patch.object(cv2, "getWindowProperty", side_effect=error):
            self.assertFalse(main.is_window_open("camera"))

    def test_hud_fits_small_frame_and_keeps_keyboard_shortcuts(self):
        frame = np.zeros((240, 320, 3), dtype=np.uint8)
        messages = []

        def measure(panel, text, origin, font, scale, color, thickness, **kwargs):
            (width, height), baseline = cv2.getTextSize(text, font, scale, thickness)
            self.assertLess(origin[0] + width, panel.shape[1])
            self.assertGreaterEqual(origin[1] - height, 0)
            self.assertLess(origin[1] + baseline, panel.shape[0])
            messages.append(text)

        with patch.object(cv2, "putText", side_effect=measure):
            main.draw_hud(
                frame, 25.0, 5, [("person", 0.95)] * 5,
                HandTrackingSummary(unknown_hands=["Unknown"]), True, True, True, "mps",
                "custom-model-name-" * 12,
            )
        self.assertTrue(any("[E] Hearts" in text for text in messages))
        self.assertTrue(any(text.endswith("...") for text in messages))


if __name__ == "__main__":
    unittest.main()
