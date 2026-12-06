import random
import unittest

import numpy as np

import _paths  # noqa: F401
from hand_tracking import HandDetection, Point3D, calculate_angle_deg
from portal_effects import (
    FADE_OUT_DURATION,
    HOLD_SECONDS,
    SPAWN_DURATION,
    LPortalEffect,
    detect_l_gesture,
)
from test_energy_box_effects import make_hand_at
from test_hand_tracking import build_synthetic_hand
from test_heart_effects import finger_heart


def build_l_gesture_hand(
    center_x: float = 0.50,
    center_y: float = 0.56,
    mirror_x: bool = False,
    label: str = "Right",
    thumb_open_factor: float = 1.0,
) -> HandDetection:
    """
    Create a synthetic 21-landmark hand at a configurable opening stage `thumb_open_factor` in [0.0, 1.0]:
    - thumb_open_factor = 0.12: thumb and index close together (spark_seed stage).
    - thumb_open_factor = 0.50: thumb and index halfway open (stretching stage).
    - thumb_open_factor = 1.00: full ~90-degree L gesture (active_triangle stage).
    """
    base = build_synthetic_hand({"index"}, mirror_x=False)
    wx, wy = base[0].x, base[0].y

    # Interpolate thumb joints from adducted alongside index base (closed L-seed)
    # to full horizontal 90-deg L-shape
    f = max(0.05, min(1.0, thumb_open_factor))
    base[1] = Point3D(wx - 0.05, wy - 0.06, 0.0)
    base[2] = Point3D(wx - (0.072 + 0.018 * f), wy - 0.13, 0.0)
    base[3] = Point3D(wx - (0.084 + 0.076 * f), wy - (0.195 - 0.055 * f), 0.0)
    base[4] = Point3D(wx - (0.094 + 0.136 * f), wy - (0.245 - 0.095 * f), 0.0)

    dx = center_x - 0.46
    dy = center_y - 0.58
    pts = [Point3D(p.x + dx, p.y + dy, 0.0) for p in base]

    if mirror_x:
        pts = [Point3D(2.0 * center_x - p.x, p.y, 0.0) for p in pts]

    return HandDetection(
        label=label,
        confidence=0.95,
        landmarks=pts,
        finger_states={"thumb": f > 0.5, "index": True, "middle": False, "ring": False, "pinky": False},
        finger_count=2 if f > 0.5 else 1,
        is_reliable=True,
    )


class TestLGesturePortal(unittest.TestCase):
    def setUp(self) -> None:
        self.portal = LPortalEffect(random.Random(11))
        self.frame = np.zeros((360, 640, 3), dtype=np.uint8)

    def test_l_gesture_recognized_and_forms_right_triangle_geometry(self) -> None:
        aspect = 16 / 9
        for label in ("Left", "Right"):
            for mirrored in (False, True):
                with self.subTest(label=label, mirrored=mirrored):
                    hand = build_l_gesture_hand(0.48, 0.56, mirror_x=mirrored, label=label, thumb_open_factor=1.0)
                    candidate = detect_l_gesture([hand], aspect)
                    self.assertIsNotNone(candidate)
                    assert candidate is not None
                    self.assertEqual(candidate.hand_label, label)
                    self.assertTrue(candidate.is_full_l)
                    self.assertGreaterEqual(candidate.openness, 0.80)

                    v0 = (candidate.corner_vertex[0] * aspect, candidate.corner_vertex[1])
                    v_idx = (candidate.index_vertex[0] * aspect, candidate.index_vertex[1])
                    v_th = (candidate.thumb_vertex[0] * aspect, candidate.thumb_vertex[1])
                    right_angle = calculate_angle_deg(v_idx, v0, v_th)
                    self.assertAlmostEqual(right_angle, 90.0, delta=6.0)

    def test_other_gestures_do_not_falsely_activate_l_portal(self) -> None:
        pointing = HandDetection(
            label="Right",
            confidence=0.95,
            landmarks=build_synthetic_hand({"index"}),
            is_reliable=True,
        )
        self.assertIsNone(detect_l_gesture([pointing], 16 / 9, allow_partial=True))

        open_palm = HandDetection(
            label="Right",
            confidence=0.95,
            landmarks=build_synthetic_hand({"thumb", "index", "middle", "ring", "pinky"}),
            is_reliable=True,
        )
        self.assertIsNone(detect_l_gesture([open_palm], 16 / 9, allow_partial=True))

        fist = HandDetection(
            label="Right",
            confidence=0.95,
            landmarks=build_synthetic_hand(set()),
            is_reliable=True,
        )
        self.assertIsNone(detect_l_gesture([fist], 16 / 9, allow_partial=True))

        peace = HandDetection(
            label="Right",
            confidence=0.95,
            landmarks=build_synthetic_hand({"index", "middle"}),
            is_reliable=True,
        )
        self.assertIsNone(detect_l_gesture([peace], 16 / 9, allow_partial=True))

        self.assertIsNone(detect_l_gesture([finger_heart()], 16 / 9, allow_partial=True))

    def test_six_state_lifecycle_spark_seed_stretching_active_retracting_fade_out(self) -> None:
        hand_seed = build_l_gesture_hand(0.45, 0.55, thumb_open_factor=0.14)
        hand_half = build_l_gesture_hand(0.45, 0.55, thumb_open_factor=0.52)
        hand_full = build_l_gesture_hand(0.45, 0.55, thumb_open_factor=1.00)
        hand_moved = build_l_gesture_hand(0.68, 0.48, thumb_open_factor=1.00)

        # 1. Start from closed/parting fingers -> transitions to 'spark_seed'
        self.portal.render(self.frame, [hand_seed], 0.0)
        t = HOLD_SECONDS + 0.01
        self.frame.fill(0)
        self.portal.render(self.frame, [hand_seed], t)
        self.assertEqual(self.portal.state, "spark_seed")
        seed_growth = self.portal._growth
        self.assertTrue(self.frame.any())

        # 2. User opens fingers halfway -> transitions to 'stretching' and grows legs outward
        for _ in range(3):
            t += 0.04
            self.frame.fill(0)
            self.portal.render(self.frame, [hand_half], t)
        self.assertEqual(self.portal.state, "stretching")
        stretch_growth = self.portal._growth
        self.assertGreater(stretch_growth, seed_growth)

        # 3. User opens to full L shape -> completes hypotenuse & transitions to 'active_triangle'
        for _ in range(5):
            t += 0.05
            self.portal.render(self.frame, [hand_full], t)
        self.assertEqual(self.portal.state, "active_triangle")
        self.assertGreater(self.portal._growth, stretch_growth)

        # Verify soft blur interior inside active right triangle
        yy, xx = np.indices((360, 640))
        checker = (((xx // 4) + (yy // 4)) % 2) * 180 + 30
        checker_frame = np.stack([checker, checker, checker], axis=-1).astype(np.uint8)
        rendered = checker_frame.copy()
        t += 0.04
        self.portal.render(rendered, [hand_full], t)
        cx_px = int(round(self.portal._cx * 640))
        cy_px = int(round(self.portal._cy * 360))
        patch_new = rendered[cy_px - 6 : cy_px + 6, cx_px - 6 : cx_px + 6, 0].astype(np.float32)
        patch_orig = checker_frame[cy_px - 6 : cy_px + 6, cx_px - 6 : cx_px + 6, 0].astype(np.float32)
        gy_new, gx_new = np.gradient(patch_new)
        gy_orig, gx_orig = np.gradient(patch_orig)
        self.assertLess(float(np.hypot(gx_new, gy_new).mean()), float(np.hypot(gx_orig, gy_orig).mean()) * 0.80)

        # Move hand -> triangle follows smoothly
        initial_cx = self.portal._cx
        for _ in range(4):
            t += 0.04
            self.portal.render(self.frame, [hand_moved], t)
        self.assertGreater(self.portal._cx, initial_cx + 0.12)

        # 4. User starts closing fingers inward -> transitions to 'retracting' and shrinks
        active_growth = self.portal._growth
        for _ in range(3):
            t += 0.04
            self.portal.render(self.frame, [hand_half], t)
        self.assertEqual(self.portal.state, "retracting")
        self.assertLess(self.portal._growth, active_growth)

        # 5. User closes fingers back together -> transitions to 'fade_out'
        for _ in range(3):
            t += 0.04
            self.portal.render(self.frame, [hand_seed], t)
        self.assertEqual(self.portal.state, "fade_out")

        # 6. Fade out completes -> returns cleanly to 'idle'
        t_done = t + FADE_OUT_DURATION + 0.05
        self.frame.fill(0)
        self.portal.render(self.frame, [], t_done)
        self.assertEqual(self.portal.state, "idle")
        self.assertFalse(self.frame.any())

    def test_higher_priority_gestures_gracefully_fade_out_portal(self) -> None:
        hand = build_l_gesture_hand(0.50, 0.55, thumb_open_factor=1.0)
        t = 0.0
        for _ in range(7):
            self.portal.render(self.frame, [hand], t)
            t += 0.06
        self.assertEqual(self.portal.state, "active_triangle")

        # Finger-heart (higher priority) activates -> portal transitions to 'fade_out'
        self.portal.render(self.frame, [finger_heart()], t + 0.04)
        self.assertEqual(self.portal.state, "fade_out")

        # Re-activate and test suppression by Two-Hand Energy Box
        for _ in range(5):
            t += 0.05
            self.portal.render(self.frame, [hand], t)
        self.assertEqual(self.portal.state, "active_triangle")
        two_hands_box = [make_hand_at(0.25, 0.52, label="Left"), make_hand_at(0.75, 0.52, label="Right")]
        self.portal.render(self.frame, two_hands_box, t + 0.04)
        self.assertEqual(self.portal.state, "fade_out")


if __name__ == "__main__":
    unittest.main()
