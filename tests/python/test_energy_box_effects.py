import random
import unittest

import numpy as np

import _paths  # noqa: F401
from energy_box_effects import (
    ACTIVATION_HOLD_SECONDS,
    BURST_DURATION,
    COLLAPSE_SHRINK_DURATION,
    COLLAPSE_TOTAL_DURATION,
    CUBE_EDGES,
    CUBE_FACES,
    CUBE_VERTICES_3D,
    FADE_OUT_DURATION,
    MAX_BURST_PARTICLES,
    OPENING_DURATION,
    POST_BURST_COOLDOWN,
    ROT_SPEED_X_DEG,
    ROT_SPEED_Y_DEG,
    TRACKING_GRACE_SECONDS,
    EnergyBoxEffect,
    detect_energy_box_pose,
    project_cube_vertices,
    rotation_matrix_xy,
)
from hand_tracking import HandDetection, Point3D
from test_hand_tracking import build_synthetic_hand


def make_hand_at(center_x: float, center_y: float = 0.52, extended=None, label: str = "Left") -> HandDetection:
    if extended is None:
        extended = {"thumb", "index", "middle", "ring", "pinky"}
    base_pts = build_synthetic_hand(set(extended))
    dx = center_x - 0.50
    dy = center_y - 0.62
    shifted = [Point3D(x=p.x + dx, y=p.y + dy, z=0.0) for p in base_pts]
    return HandDetection(label=label, confidence=0.95, landmarks=shifted, finger_count=len(extended), is_reliable=True)


class TestEnergyBoxEffects(unittest.TestCase):
    def setUp(self) -> None:
        self.effect = EnergyBoxEffect(random.Random(42))
        yy, xx = np.indices((360, 640))
        checker = (((xx // 6) + (yy // 6)) % 2) * 180 + 30
        self.base_frame = np.stack([checker, checker, checker], axis=-1).astype(np.uint8)

    def test_3d_cube_geometry_rotation_and_perspective_projection(self) -> None:
        self.assertEqual(CUBE_VERTICES_3D.shape, (8, 3))
        self.assertEqual(len(CUBE_EDGES), 12)
        self.assertEqual(len(CUBE_FACES), 6)
        self.assertEqual(ROT_SPEED_X_DEG, 12.0)
        self.assertEqual(ROT_SPEED_Y_DEG, 20.0)

        # Rotation matrix must be orthonormal with determinant +1
        rot = rotation_matrix_xy(24.0, 40.0)
        np.testing.assert_allclose(rot @ rot.T, np.eye(3), atol=1e-5)
        self.assertAlmostEqual(float(np.linalg.det(rot)), 1.0, places=5)

        # Perspective projection: front vertices (z > 0) have larger perspective factor than back vertices (z < 0)
        pts_2d, rotated_3d, persp = project_cube_vertices(320.0, 180.0, 60.0, 20.0, 35.0)
        self.assertEqual(pts_2d.shape, (8, 2))
        front_idx = int(np.argmax(rotated_3d[:, 2]))
        back_idx = int(np.argmin(rotated_3d[:, 2]))
        self.assertGreater(float(persp[front_idx]), float(persp[back_idx]))

    def test_pose_detection_handles_label_swapping_and_rejects_fists(self) -> None:
        left_open = make_hand_at(0.28, 0.52, label="Left")
        right_open = make_hand_at(0.72, 0.52, label="Right")

        self.assertIsNone(detect_energy_box_pose([left_open], 16 / 9))

        pose1 = detect_energy_box_pose([left_open, right_open], 16 / 9)
        # Swap hand order and swap Left/Right labels (simulating mirroring / handedness swap)
        swapped_hands = [
            make_hand_at(0.72, 0.52, label="Left"),
            make_hand_at(0.28, 0.52, label="Right"),
        ]
        pose2 = detect_energy_box_pose(swapped_hands, 16 / 9)

        self.assertIsNotNone(pose1)
        self.assertIsNotNone(pose2)
        assert pose1 is not None and pose2 is not None
        self.assertTrue(pose1.is_valid_open_pose)
        self.assertTrue(pose2.is_valid_open_pose)
        self.assertAlmostEqual(pose1.center[0], pose2.center[0], places=5)
        self.assertAlmostEqual(pose1.distance, pose2.distance, places=5)

        # Two closed fists do not trigger open pose or seed pose
        left_fist = make_hand_at(0.28, 0.52, extended=set(), label="Left")
        right_fist = make_hand_at(0.72, 0.52, extended=set(), label="Right")
        fist_pose = detect_energy_box_pose([left_fist, right_fist], 16 / 9)
        assert fist_pose is not None
        self.assertFalse(fist_pose.is_valid_open_pose)
        self.assertFalse(fist_pose.is_valid_seed_pose)

    def test_seed_open_rotate_scale_collapse_burst_and_reopen(self) -> None:
        hands_seed = [make_hand_at(0.46, 0.52, label="Left"), make_hand_at(0.54, 0.52, label="Right")]
        hands_medium = [make_hand_at(0.32, 0.52, label="Left"), make_hand_at(0.68, 0.52, label="Right")]
        hands_wide = [make_hand_at(0.20, 0.44, label="Left"), make_hand_at(0.84, 0.44, label="Right")]
        hands_close = [make_hand_at(0.47, 0.52, label="Left"), make_hand_at(0.53, 0.52, label="Right")]

        # 1. Two hands close together -> spawns 'energy_seed'
        frame = self.base_frame.copy()
        self.effect.render(frame, hands_seed, 0.0)
        self.assertEqual(self.effect.state, "idle")
        t = ACTIVATION_HOLD_SECONDS + 0.02
        self.effect.render(frame, hands_seed, t)
        self.assertEqual(self.effect.state, "energy_seed")

        # 2. Hands move apart -> transforms into 'opening' -> 'rotating_cube'
        t += 0.04
        self.effect.render(frame, hands_medium, t)
        self.assertEqual(self.effect.state, "opening")

        t += OPENING_DURATION + 0.02
        frame = self.base_frame.copy()
        self.effect.render(frame, hands_medium, t)
        self.assertEqual(self.effect.state, "rotating_cube")
        scale_medium = self.effect._cube_scale
        ang_x_before, ang_y_before = self.effect.angle_x_deg, self.effect.angle_y_deg

        # Verify localized glass blur inside cube silhouette while outer corners remain untouched
        gy, gx = np.gradient(frame[155:205, 290:350, 0].astype(np.float32))
        base_gy, base_gx = np.gradient(self.base_frame[155:205, 290:350, 0].astype(np.float32))
        self.assertLess(float(np.hypot(gx, gy).mean()), float(np.hypot(base_gx, base_gy).mean()) * 0.78)
        self.assertTrue(np.array_equal(frame[:20, :20], self.base_frame[:20, :20]))

        # 3. Hands move wider apart and shift upward -> cube grows and follows palm midpoint
        for _ in range(4):
            t += 0.05
            self.effect.render(self.base_frame.copy(), hands_wide, t)
        self.assertGreater(self.effect._cube_scale, scale_medium * 1.20)
        self.assertNotEqual(self.effect.angle_x_deg, ang_x_before)
        self.assertNotEqual(self.effect.angle_y_deg, ang_y_before)
        self.assertLess(self.effect._cy, 0.49)

        # 4. Hands move closer together -> transitions to 'collapsing' (orb) -> 'burst' -> 'idle'
        t += 0.04
        self.effect.render(self.base_frame.copy(), hands_close, t)
        self.assertEqual(self.effect.state, "collapsing")

        t_orb = t + COLLAPSE_SHRINK_DURATION + 0.08
        orb_frame = np.zeros_like(self.base_frame)
        self.effect.render(orb_frame, hands_close, t_orb)
        self.assertEqual(self.effect.state, "collapsing")
        self.assertTrue(orb_frame.any())

        t_burst = t + COLLAPSE_TOTAL_DURATION + 0.02
        burst_frame = np.zeros_like(self.base_frame)
        self.effect.render(burst_frame, hands_close, t_burst)
        self.assertEqual(self.effect.state, "burst")
        self.assertEqual(len(self.effect._burst_particles), MAX_BURST_PARTICLES)
        self.assertTrue(burst_frame.any())

        t_done = t_burst + BURST_DURATION + 0.02
        self.effect.render(np.zeros_like(self.base_frame), [], t_done)
        self.assertEqual(self.effect.state, "idle")

        # 5. User can reopen the cube afterward
        t_reopen = t_done + POST_BURST_COOLDOWN + 0.05
        self.effect.render(self.base_frame.copy(), hands_medium, t_reopen)
        self.effect.render(self.base_frame.copy(), hands_medium, t_reopen + ACTIVATION_HOLD_SECONDS + 0.02)
        self.assertEqual(self.effect.state, "opening")

    def test_rotation_is_independent_of_fps(self) -> None:
        hands = [make_hand_at(0.30, 0.52, label="Left"), make_hand_at(0.70, 0.52, label="Right")]
        eff_low_fps = EnergyBoxEffect(random.Random(1))
        eff_high_fps = EnergyBoxEffect(random.Random(1))

        # Run eff_low_fps in 3 coarse steps to t=1.50s
        for t in (0.0, 0.16, 1.50):
            eff_low_fps.render(self.base_frame.copy(), hands, t)

        # Run eff_high_fps in 30 fine steps to t=1.50s
        for i in range(31):
            eff_high_fps.render(self.base_frame.copy(), hands, i * 0.05)

        self.assertAlmostEqual(eff_low_fps.angle_x_deg, eff_high_fps.angle_x_deg, places=5)
        self.assertAlmostEqual(eff_low_fps.angle_y_deg, eff_high_fps.angle_y_deg, places=5)

    def test_tracking_loss_holds_briefly_then_fades_out_without_burst(self) -> None:
        hands = [make_hand_at(0.30, 0.52, label="Left"), make_hand_at(0.70, 0.52, label="Right")]
        self.effect.render(self.base_frame.copy(), hands, 0.0)
        self.effect.render(self.base_frame.copy(), hands, ACTIVATION_HOLD_SECONDS + 0.02)
        t_active = ACTIVATION_HOLD_SECONDS + OPENING_DURATION + 0.05
        self.effect.render(self.base_frame.copy(), hands, t_active)
        self.assertEqual(self.effect.state, "rotating_cube")

        self.effect.render(self.base_frame.copy(), [], t_active + TRACKING_GRACE_SECONDS * 0.5)
        self.assertEqual(self.effect.state, "rotating_cube")

        t_lost = t_active + TRACKING_GRACE_SECONDS + 0.05
        self.effect.render(self.base_frame.copy(), [], t_lost)
        self.assertEqual(self.effect.state, "fade_out")

        self.effect.render(self.base_frame.copy(), [], t_lost + FADE_OUT_DURATION + 0.05)
        self.assertEqual(self.effect.state, "idle")

    def test_toggle_disables_and_clears_state(self) -> None:
        hands = [make_hand_at(0.30, 0.52, label="Left"), make_hand_at(0.70, 0.52, label="Right")]
        self.effect.render(self.base_frame.copy(), hands, 0.0)
        self.effect.render(self.base_frame.copy(), hands, ACTIVATION_HOLD_SECONDS + 0.02)
        self.assertEqual(self.effect.state, "opening")

        self.effect.toggle()
        self.assertFalse(self.effect.enabled)
        self.assertEqual(self.effect.state, "idle")


if __name__ == "__main__":
    unittest.main()
