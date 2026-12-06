#!/usr/bin/env python3
"""
Unit tests cho logic Hand Tracking và Finger Counting (hand_tracking.py).
Kiểm tra:
- Tính toán góc khớp (calculate_angle_deg).
- Nhận diện từng ngón tay (thumb, index, middle, ring, pinky) từ 0 đến 5 ngón.
- Tính bất biến khi lật gương (mirrored webcam) và khi xoay bàn tay.
- Xử lý độ tin cậy thấp -> trả về 'Unknown'.
- Làm mượt theo thời gian (TemporalFingerSmoother) chống nhấp nháy.
- Vẽ skeleton & 21 landmarks lên frame OpenCV.
"""

import math
import tempfile
import unittest
from dataclasses import replace
from io import BytesIO
from pathlib import Path
from types import SimpleNamespace
from typing import List, Set
from unittest.mock import patch

import numpy as np

import _paths  # noqa: F401
from hand_tracking import (
    HAND_CONNECTIONS,
    HandDetection,
    HandTracker,
    HandTrackingSummary,
    Point3D,
    TemporalFingerSmoother,
    calculate_angle_deg,
    draw_hand_landmarks,
    ensure_hand_landmarker_model,
    evaluate_finger_states,
    is_hand_geometry_reliable,
    normalize_handedness_label,
)


def build_synthetic_hand(extended_fingers: Set[str], mirror_x: bool = False, rotate_deg: float = 0.0) -> List[Point3D]:
    """
    Tạo bộ 21 landmarks bàn tay chuẩn hóa trong mặt phẳng [0, 1]x[0, 1].
    Cổ tay (Wrist 0) đặt tại (0.50, 0.78).
    Các khớp MCP của 4 ngón dài đặt trên cung lòng bàn tay.
    - Ngón nào có tên trong `extended_fingers` sẽ duỗi thẳng hướng ra xa cổ tay.
    - Ngón nào không có trong `extended_fingers` sẽ gập khớp PIP/DIP (hoặc MCP/IP với ngón cái)
      quay về phía lòng bàn tay.
    """
    pts = [(0.0, 0.0)] * 21

    # Wrist
    wx, wy = 0.50, 0.78
    pts[0] = (wx, wy)

    # 4 gốc ngón dài (MCP: 5, 9, 13, 17)
    finger_specs = {
        "index": (5, 6, 7, 8, -0.07, -0.18),
        "middle": (9, 10, 11, 12, -0.02, -0.20),
        "ring": (13, 14, 15, 16, 0.03, -0.19),
        "pinky": (17, 18, 19, 20, 0.08, -0.16),
    }

    for name, (mcp_i, pip_i, dip_i, tip_i, dx, dy) in finger_specs.items():
        mcp_x, mcp_y = wx + dx, wy + dy
        pts[mcp_i] = (mcp_x, mcp_y)

        # Vector hướng dọc theo ngón tay khi duỗi
        dir_len = math.hypot(dx, dy)
        ux, uy = (dx * 0.35) / dir_len, dy / dir_len
        norm_u = math.hypot(ux, uy)
        ux, uy = ux / norm_u, uy / norm_u

        if name in extended_fingers:
            # Duỗi thẳng: PIP, DIP, TIP nằm thẳng hàng theo vector (ux, uy)
            pts[pip_i] = (mcp_x + ux * 0.07, mcp_y + uy * 0.07)
            pts[dip_i] = (mcp_x + ux * 0.13, mcp_y + uy * 0.13)
            pts[tip_i] = (mcp_x + ux * 0.19, mcp_y + uy * 0.19)
        else:
            # Gập lại: PIP nhô nhẹ, sau đó DIP và TIP gập ngược về phía cổ tay / lòng bàn tay
            pip_x, pip_y = mcp_x + ux * 0.05, mcp_y + uy * 0.05
            pts[pip_i] = (pip_x, pip_y)
            pts[dip_i] = (pip_x - ux * 0.03 + 0.01, pip_y - uy * 0.04)
            pts[tip_i] = (mcp_x - ux * 0.01, mcp_y - uy * 0.03)

    # Ngón cái (1=CMC, 2=MCP, 3=IP, 4=TIP)
    pts[1] = (wx - 0.06, wy - 0.05)
    pts[2] = (wx - 0.11, wy - 0.11)
    if "thumb" in extended_fingers:
        # Duỗi thẳng hướng chếch ra ngoài bên trái lòng bàn tay
        pts[3] = (wx - 0.16, wy - 0.17)
        pts[4] = (wx - 0.21, wy - 0.23)
    else:
        # Gập ngang qua lòng bàn tay về gần gốc ngón giữa (9) / ngón áp út (13)
        pts[3] = (wx - 0.06, wy - 0.13)
        pts[4] = (wx - 0.01, wy - 0.14)

    # Áp dụng phép xoay quanh cổ tay nếu có
    if abs(rotate_deg) > 1e-6:
        rad = math.radians(rotate_deg)
        cos_a, sin_a = math.cos(rad), math.sin(rad)
        rotated = []
        for x, y in pts:
            rx = wx + (x - wx) * cos_a - (y - wy) * sin_a
            ry = wy + (x - wx) * sin_a + (y - wy) * cos_a
            rotated.append((rx, ry))
        pts = rotated

    # Áp dụng lật gương ngang nếu mirror_x=True
    if mirror_x:
        pts = [(1.0 - x, y) for x, y in pts]

    return [Point3D(x=x, y=y, z=0.0) for x, y in pts]


class TestFingerCountingLogic(unittest.TestCase):
    """Kiểm thử toàn diện thuật toán đếm ngón tay và Hand Tracking."""

    def test_calculate_angle_deg(self) -> None:
        self.assertAlmostEqual(calculate_angle_deg((0.0, 0.0), (1.0, 0.0), (2.0, 0.0)), 180.0, places=3)
        self.assertAlmostEqual(calculate_angle_deg((0.0, 1.0), (0.0, 0.0), (1.0, 0.0)), 90.0, places=3)
        self.assertEqual(calculate_angle_deg((1.0, 1.0), (1.0, 1.0), (2.0, 2.0)), 0.0)

    def test_count_0_to_5_fingers(self) -> None:
        cases = [
            (set(), 0),
            ({"index"}, 1),
            ({"thumb"}, 1),
            ({"index", "middle"}, 2),
            ({"index", "middle", "ring"}, 3),
            ({"index", "middle", "ring", "pinky"}, 4),
            ({"thumb", "index", "middle", "ring", "pinky"}, 5),
        ]
        for extended_set, expected_count in cases:
            with self.subTest(extended=extended_set, expected=expected_count):
                landmarks = build_synthetic_hand(extended_set)
                states, count = evaluate_finger_states(landmarks)
                self.assertEqual(count, expected_count)
                for finger in ("thumb", "index", "middle", "ring", "pinky"):
                    self.assertEqual(states[finger], finger in extended_set)

    def test_mirrored_and_rotated_hands_invariance(self) -> None:
        """Đảm bảo thuật toán hoạt động chính xác khi ảnh lật gương hoặc bàn tay nghiêng góc."""
        for angle in (-35.0, 0.0, 40.0, 90.0):
            for mirror in (False, True):
                landmarks = build_synthetic_hand({"thumb", "index", "pinky"}, mirror_x=mirror, rotate_deg=angle)
                states, count = evaluate_finger_states(landmarks)
                self.assertEqual(count, 3, f"Sai lệch tại mirror={mirror}, rotate_deg={angle}")
                self.assertTrue(states["thumb"])
                self.assertTrue(states["index"])
                self.assertTrue(states["pinky"])
                self.assertFalse(states["middle"])
                self.assertFalse(states["ring"])

    def test_handedness_normalization(self) -> None:
        self.assertEqual(normalize_handedness_label("Left", 0.92, is_mirrored=True), "Right")
        self.assertEqual(normalize_handedness_label("Right", 0.88, is_mirrored=True), "Left")
        self.assertEqual(normalize_handedness_label("Left", 0.92, is_mirrored=False), "Left")
        self.assertEqual(normalize_handedness_label("Right", 0.88, is_mirrored=False), "Right")
        # Độ tin cậy thấp -> Unknown
        self.assertEqual(normalize_handedness_label("Left", 0.30, is_mirrored=True), "Unknown")
        self.assertEqual(normalize_handedness_label(None, 0.95, is_mirrored=True), "Unknown")

    def test_unreliable_detection_returns_false(self) -> None:
        valid_hand = build_synthetic_hand({"index", "middle"})
        self.assertTrue(is_hand_geometry_reliable(valid_hand, confidence=0.85))
        # Confidence quá thấp
        self.assertFalse(is_hand_geometry_reliable(valid_hand, confidence=0.25))
        # Số lượng landmark không đủ 21
        self.assertFalse(is_hand_geometry_reliable(valid_hand[:15], confidence=0.95))
        # Bàn tay suy biến (tất cả điểm trùng nhau)
        collapsed = [Point3D(0.5, 0.5, 0.0) for _ in range(21)]
        self.assertFalse(is_hand_geometry_reliable(collapsed, confidence=0.95))
        for x in (-0.02, float("nan")):
            invalid = valid_hand.copy()
            invalid[8] = replace(invalid[8], x=x)
            self.assertFalse(is_hand_geometry_reliable(invalid, confidence=0.95))

    def test_temporal_smoothing_suppresses_flicker(self) -> None:
        smoother = TemporalFingerSmoother(window_size=5)
        self.assertEqual(smoother.update_slot("Left", 5), 5)
        self.assertEqual(smoother.update_slot("Left", 5), 5)
        # Nhiễu 1 frame rơi xuống 2 -> vẫn giữ 5 nhờ majority vote
        self.assertEqual(smoother.update_slot("Left", 2), 5)
        # Khi cử chỉ thực sự đổi sang 2 ngón trong các frame kế tiếp -> cập nhật sang 2
        self.assertEqual(smoother.update_slot("Left", 2), 2)
        self.assertEqual(smoother.update_slot("Left", 2), 2)

    def test_draw_hand_landmarks_on_frame(self) -> None:
        self.assertEqual(len(HAND_CONNECTIONS), 21)
        frame = np.zeros((480, 640, 3), dtype=np.uint8)
        hand = HandDetection(
            label="Right",
            confidence=0.94,
            landmarks=build_synthetic_hand({"index", "middle"}),
            finger_count=2,
            is_reliable=True,
        )
        summary = HandTrackingSummary(
            hands=[hand],
            left_fingers=None,
            right_fingers="2 fingers",
            total_fingers="2 fingers",
        )
        draw_hand_landmarks(frame, summary, show_landmarks=True)
        # Đảm bảo các pixel xương và landmark đã được vẽ lên frame
        self.assertGreater(int(frame.sum()), 0)

    def test_hud_and_hand_tracker_integration(self) -> None:
        """Kiểm thử tích hợp HandTracker (MediaPipe VIDEO mode) và draw_hud của main.py."""
        from main import draw_hud

        frame = np.zeros((720, 1280, 3), dtype=np.uint8)
        tracker = HandTracker(is_mirrored=True)
        try:
            summary = tracker.process_frame(frame, timestamp_ms=10)
            self.assertEqual(summary.total_fingers, "0 fingers")

            draw_hud(
                frame=frame,
                fps=30.0,
                total_objects=2,
                detected_items=[("person", 0.92), ("cell phone", 0.87)],
                hand_summary=summary,
                yolo_enabled=True,
                hand_tracking_enabled=True,
                show_landmarks=True,
                device="mps",
                model_name="yolo11n.pt",
            )
            self.assertGreater(int(frame.sum()), 0)
        finally:
            tracker.close()

    def test_two_right_hands_have_independent_counts_and_keep_their_label(self) -> None:
        tracker = HandTracker(is_mirrored=False)
        lower = build_synthetic_hand({"index", "middle"})
        upper = build_synthetic_hand({"thumb", "index", "middle", "ring", "pinky"})
        lower = [replace(p, x=p.x - 0.20) for p in lower]
        upper = [replace(p, x=p.x + 0.20) for p in upper]
        categories = [[SimpleNamespace(category_name="Right", score=0.95)]] * 2
        result = SimpleNamespace(hand_landmarks=[lower, upper], handedness=categories)
        frame = np.zeros((480, 480, 3), dtype=np.uint8)
        try:
            with patch.object(tracker._landmarker, "detect_for_video", return_value=result):
                for frame_id in range(1, 4):
                    summary = tracker.process_frame(frame, frame_id)
                    self.assertEqual(summary.right_fingers, "2 fingers / 5 fingers")
                    self.assertEqual(summary.total_fingers, "7 fingers")
                    result.hand_landmarks.reverse()
                upper[4] = replace(upper[4], y=-0.05)
                summary = tracker.process_frame(frame, 4)
                self.assertEqual(summary.right_fingers, "2 fingers / Unknown")
                self.assertEqual(summary.total_fingers, "2+ (Unknown)")
        finally:
            tracker.close()

    def test_custom_model_is_never_downloaded_or_overwritten(self) -> None:
        with tempfile.TemporaryDirectory() as directory, patch("hand_tracking.urllib.request.urlopen") as download:
            custom = Path(directory) / "custom.task"
            with self.assertRaises(FileNotFoundError):
                HandTracker(model_path=str(custom))
            custom.write_bytes(b"invalid user model")
            with self.assertRaises((ValueError, RuntimeError)):
                HandTracker(model_path=str(custom))
            self.assertEqual(custom.read_bytes(), b"invalid user model")
            download.assert_not_called()

    def test_default_model_is_replaced_only_by_a_valid_download(self) -> None:
        model = (Path(__file__).resolve().parents[2] / "hand_landmarker.task").read_bytes()
        with tempfile.TemporaryDirectory() as directory, patch("hand_tracking.urllib.request.urlopen") as download:
            default = Path(directory) / "hand_landmarker.task"
            default.write_bytes(b"old invalid model")
            download.return_value = BytesIO(model[:500_000])
            with self.assertRaises(RuntimeError):
                ensure_hand_landmarker_model(default)
            self.assertEqual(default.read_bytes(), b"old invalid model")
            self.assertEqual(list(default.parent.iterdir()), [default])
            download.return_value = BytesIO(model)
            self.assertEqual(ensure_hand_landmarker_model(default), str(default))
            self.assertEqual(default.read_bytes(), model)
            ensure_hand_landmarker_model(default)
            self.assertEqual(download.call_count, 2)


if __name__ == "__main__":
    unittest.main()
