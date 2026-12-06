import random
import unittest

import numpy as np

import _paths  # noqa: F401
from butterfly_effects import (
    BUTTERFLY_PALETTES,
    EMISSION_COOLDOWN,
    HOLD_SECONDS,
    MAX_BUTTERFLIES,
    ButterflyEffect,
    _get_butterfly_sprite,
    _get_magic_sparkle_sprite,
    detect_butterfly_hand,
)
from hand_tracking import HandDetection
from test_energy_box_effects import make_hand_at
from test_hand_tracking import build_synthetic_hand
from test_heart_effects import finger_heart
from test_portal_effects import build_l_gesture_hand


class TestButterflyMagicEffects(unittest.TestCase):
    def setUp(self) -> None:
        self.effect = ButterflyEffect(random.Random(21))
        self.frame = np.zeros((360, 640, 3), dtype=np.uint8)

    def test_prerendered_butterfly_sprites_have_soft_glow_and_translucent_wings(self) -> None:
        for idx in range(len(BUTTERFLY_PALETTES)):
            sprite = _get_butterfly_sprite(idx)
            self.assertEqual(sprite.shape, (128, 128, 4))
            alpha = sprite[..., 3]
            self.assertEqual(float(alpha[0, 0]), 0.0)
            self.assertGreater(float(alpha[64, 64]), 0.70)
            feathered = np.count_nonzero((alpha > 0.02) & (alpha < 0.90))
            self.assertGreater(feathered, 800)

        sparkle = _get_magic_sparkle_sprite()
        self.assertGreater(float(sparkle[18, 18, 3]), 0.85)

    def test_open_hand_recognition_and_conflict_avoidance(self) -> None:
        open_hand = make_hand_at(0.50, 0.55, label="Right")
        cand = detect_butterfly_hand([open_hand], 16 / 9)
        self.assertIsNotNone(cand)
        assert cand is not None
        self.assertGreaterEqual(cand.extended_fingers, 4)

        # Rejects two hands (yields to two-hand 3D cube / two-hand heart)
        two_hands = [make_hand_at(0.30, 0.55, label="Left"), make_hand_at(0.70, 0.55, label="Right")]
        self.assertIsNone(detect_butterfly_hand(two_hands, 16 / 9))

        # Rejects fist, pointing, peace sign, L-gesture, and finger-heart
        for ext in (set(), {"index"}, {"index", "middle"}):
            hand = HandDetection(label="Right", confidence=0.95, landmarks=build_synthetic_hand(ext), is_reliable=True)
            self.assertIsNone(detect_butterfly_hand([hand], 16 / 9))

        self.assertIsNone(detect_butterfly_hand([build_l_gesture_hand()], 16 / 9))
        self.assertIsNone(detect_butterfly_hand([finger_heart()], 16 / 9))

    def test_burst_emission_hand_following_and_graceful_sparkle_fade_out(self) -> None:
        hand_left = make_hand_at(0.35, 0.58, label="Right")
        hand_right = make_hand_at(0.72, 0.44, label="Right")

        # Hold < HOLD_SECONDS -> no butterflies yet
        self.effect.render(self.frame, [hand_left], 0.0)
        self.effect.render(self.frame, [hand_left], 0.16)
        self.assertEqual(len(self.effect._butterflies), 0)

        # Hold >= HOLD_SECONDS -> initial burst of 3-5 butterflies
        t = HOLD_SECONDS + 0.02
        self.frame.fill(0)
        self.effect.render(self.frame, [hand_left], t)
        self.assertEqual(self.effect.state, "active")
        initial_count = len(self.effect._butterflies)
        self.assertIn(initial_count, range(3, 6))
        self.assertTrue(self.frame.any())

        # Continued hold emits 1-2 more butterflies after EMISSION_COOLDOWN
        t += EMISSION_COOLDOWN + 0.02
        self.effect.render(self.frame, [hand_left], t)
        self.assertIn(len(self.effect._butterflies) - initial_count, range(1, 3))

        # Move hand significantly to the right & up -> swarm loosely follows hand motion
        mean_x_before = float(np.mean([b.x for b in self.effect._butterflies]))
        for _ in range(6):
            t += 0.04
            self.effect.render(self.frame, [hand_right], t)
        mean_x_after = float(np.mean([b.x for b in self.effect._butterflies]))
        self.assertGreater(mean_x_after, mean_x_before + 0.03)

        # Hand disappears -> transitions to 'fading', dissolves into sparkles, then clears to 'idle'
        t_lost = t + 0.25
        self.effect.render(self.frame, [], t_lost)
        self.assertEqual(self.effect.state, "fading")

        for _ in range(15):
            t_lost += 0.08
            self.frame.fill(0)
            self.effect.render(self.frame, [], t_lost)
        self.assertEqual(self.effect.state, "idle")
        self.assertEqual(len(self.effect._butterflies), 0)
        self.assertFalse(self.frame.any())

    def test_butterfly_count_is_capped_and_toggle_clears(self) -> None:
        self.effect._spawn_butterflies(MAX_BUTTERFLIES + 10, 16 / 9, 0.0, is_burst=True)
        self.assertEqual(len(self.effect._butterflies), MAX_BUTTERFLIES)

        self.effect.toggle()
        self.assertFalse(self.effect.enabled)
        self.assertEqual(len(self.effect._butterflies), 0)


if __name__ == "__main__":
    unittest.main()
