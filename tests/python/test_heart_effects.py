import math
import random
import unittest
from dataclasses import replace
from itertools import combinations

import numpy as np

import _paths  # noqa: F401
from hand_tracking import HandDetection, Point3D
from heart_effects import (
    HEART_COLORS,
    MAX_PARTICLES,
    GlowPulse,
    HeartEffect,
    HeartParticle,
    _get_glow_pulse_sprite,
    _get_heart_sprite,
    _get_sparkle_sprite,
    detect_heart_gestures,
)
from test_hand_tracking import build_synthetic_hand


def hand_with_points(points, overrides):
    for index, (x, y) in overrides.items():
        points[index] = Point3D(x, y)
    return HandDetection(label="Unknown", confidence=0.95, landmarks=points)


def finger_heart():
    return hand_with_points(build_synthetic_hand(set()), {
        2: (0.387, 0.613),
        3: (0.438, 0.536),
        4: (0.510, 0.465),
        6: (0.444, 0.544),
        7: (0.462, 0.488),
        8: (0.485, 0.431),
    })


def mirror(hand):
    return replace(hand, landmarks=[replace(p, x=1 - p.x) for p in hand.landmarks])


class TestHeartRecognition(unittest.TestCase):
    def test_finger_heart_uses_display_coordinates_at_different_aspect_ratios(self):
        hand = finger_heart()
        for aspect in (1.0, 16 / 9, 9 / 16):
            for angle in (0, math.pi / 3):
                with self.subTest(aspect=aspect, angle=angle):
                    c, s = math.cos(angle), math.sin(angle)
                    points = [
                        Point3D(
                            0.5 + ((p.x - 0.5) * c - (p.y - 0.60) * s) / aspect,
                            0.60 + (p.x - 0.5) * s + (p.y - 0.60) * c,
                        )
                        for p in hand.landmarks
                    ]
                    transformed = replace(hand, landmarks=points, finger_count=0)
                    result, = detect_heart_gestures([transformed], aspect)
                    reflection, = detect_heart_gestures([mirror(transformed)], aspect)
                    self.assertEqual(result.kind, "finger")
                    self.assertAlmostEqual(result.anchor[0], (points[4].x + points[8].x) / 2)
                    self.assertAlmostEqual(reflection.anchor[0], 1 - result.anchor[0])
                    self.assertAlmostEqual(reflection.anchor[1], result.anchor[1])

    def test_common_gestures_and_pinches_do_not_trigger(self):
        names = ("thumb", "index", "middle", "ring", "pinky")
        for count in range(len(names) + 1):
            for extended in combinations(names, count):
                with self.subTest(extended=extended):
                    hand = hand_with_points(build_synthetic_hand(set(extended)), {})
                    self.assertEqual(detect_heart_gestures([hand], 1.0), [])

        for extended in (set(), {"middle", "ring", "pinky"}):
            for separation in (0.0, 0.012):
                with self.subTest(extended=extended, separation=separation):
                    pinch = hand_with_points(build_synthetic_hand(extended), {
                        2: (0.38, 0.64),
                        3: (0.404, 0.574),
                        4: (0.463 + separation, 0.52),
                        6: (0.456, 0.523),
                        7: (0.490, 0.487),
                        8: (0.463, 0.52),
                    })
                    self.assertEqual(detect_heart_gestures([pinch], 1.0), [])

    def test_partial_and_invalid_hands_are_ignored(self):
        hand = finger_heart()
        self.assertEqual(detect_heart_gestures([replace(hand, landmarks=hand.landmarks[:20])], 1.0), [])
        hand.landmarks[8] = Point3D(0.0, -0.10)
        self.assertEqual(detect_heart_gestures([hand], 1.0), [])
        hand.landmarks[8] = Point3D(float("nan"), 0.42)
        self.assertEqual(detect_heart_gestures([hand], 1.0), [])

    def test_close_thumb_tip_along_a_straight_index_is_recognized(self):
        hand = finger_heart()
        hand.landmarks[4] = Point3D(0.487, 0.454)
        gesture, = detect_heart_gestures([hand], 1.0)
        self.assertEqual(gesture.kind, "finger")

    def test_two_hand_heart_requires_both_tip_pairs(self):
        left = hand_with_points(build_synthetic_hand(set()), {
            0: (0.26, 0.59),
            2: (0.395, 0.53),
            3: (0.453, 0.559),
            4: (0.495, 0.574),
            5: (0.355, 0.433),
            6: (0.407, 0.386),
            7: (0.453, 0.397),
            8: (0.493, 0.432),
            9: (0.325, 0.450),
            17: (0.265, 0.442),
        })
        right = mirror(left)
        for hands in ([left, right], [right, left], [mirror(left), mirror(right)]):
            gesture, = detect_heart_gestures(hands, 16 / 9)
            self.assertEqual(gesture.kind, "two-hand")
            self.assertAlmostEqual(gesture.anchor[0], 0.50)
            self.assertAlmostEqual(gesture.anchor[1], 0.432)
        self.assertEqual(detect_heart_gestures([left], 16 / 9), [])
        right.landmarks[4] = Point3D(0.61, 0.574)
        self.assertEqual(detect_heart_gestures([left, right], 16 / 9), [])


class TestHeartAnimation(unittest.TestCase):
    def setUp(self):
        self.effect = HeartEffect(random.Random(7))
        self.frame = np.zeros((320, 320, 3), dtype=np.uint8)
        self.hand = finger_heart()

    def render(self, timestamp, hands=None):
        self.frame.fill(0)
        self.effect.render(self.frame, [self.hand] if hands is None else hands, timestamp)
        return len(self.effect._particles)

    def first_burst(self):
        for now in (0.0, 0.13, 0.26, 0.39):
            self.assertEqual(self.render(now), 0)
        count = self.render(0.42)
        self.assertTrue(self.frame.any())
        self.assertGreaterEqual(count, 8)
        self.assertLessEqual(count, 15)
        return count

    def test_hold_burst_cooldown_and_expiration(self):
        burst = self.first_burst()
        self.assertEqual(self.render(0.55), burst)
        self.assertEqual(self.render(0.66), burst)
        after_repeat = self.render(0.74)
        self.assertIn(after_repeat - burst, range(2, 5))
        self.assertEqual(self.render(0.90, []), after_repeat)
        self.assertEqual(self.render(3.0, []), 0)
        self.assertFalse(self.frame.any())

    def test_gap_release_and_toggle_require_a_fresh_hold(self):
        self.assertEqual(self.render(0), 0)
        self.assertEqual(self.render(0.48), 0)
        self.assertEqual(self.render(0.60), 0)
        self.assertEqual(self.render(0.78, []), 0)
        for now in (0.80, 0.95, 1.10):
            self.assertEqual(self.render(now), 0)
        self.assertGreater(self.render(1.22), 0)
        self.effect.toggle()
        self.assertEqual(self.render(1.25), 0)
        self.assertFalse(self.frame.any())
        self.effect.toggle()
        self.assertEqual(self.render(1.28), 0)

    def test_brief_landmark_dropout_pauses_the_hold(self):
        for now in (0, 0.15, 0.30):
            self.assertEqual(self.render(now), 0)
        self.assertEqual(self.render(0.34, []), 0)
        self.assertEqual(self.render(0.38), 0)
        self.assertEqual(self.render(0.43), 0)
        self.assertGreaterEqual(self.render(0.50), 8)

    def test_particle_age_drives_motion_scaling_and_transparency(self):
        particle = HeartParticle((0.50, 0.66), 0, 1.4, 0.075, 0.12, 0.28, 0, (170, 90, 248))
        positions = []
        peaks = []
        areas = []
        for t in (0, 0.24, 1.32):
            self.frame.fill(25)
            particle.draw(self.frame, t)
            y, x = np.where(np.any(self.frame != 25, axis=2))
            positions.append((x.mean(), y.mean()))
            peaks.append(self.frame.max())
            areas.append(len(x))
            self.assertTrue(np.all(self.frame[-1] == 25))
        self.assertGreater(positions[1][0], positions[0][0])
        self.assertLess(positions[1][1], positions[0][1])
        self.assertGreater(areas[1], areas[0])
        self.assertGreater(peaks[1], peaks[2])

    def test_particle_count_is_capped(self):
        gesture, = detect_heart_gestures([self.hand], 1.0)
        self.effect._spawn(gesture, MAX_PARTICLES, 1.0, 0)
        self.effect._spawn(gesture, 15, 1.0, 0.2)
        self.assertEqual(len(self.effect._particles), MAX_PARTICLES)

    def test_prerendered_sprites_have_antialiased_glow_and_transparent_borders(self):
        for color in HEART_COLORS:
            sprite = _get_heart_sprite(color)
            self.assertEqual(sprite.shape[2], 4)
            alpha = sprite[..., 3]
            self.assertEqual(float(alpha[0, 0]), 0.0)
            self.assertGreater(float(alpha[sprite.shape[0] // 2, sprite.shape[1] // 2]), 0.95)
            # Soft glow and antialiased edge must produce intermediate alpha values
            feathered = np.count_nonzero((alpha > 0.02) & (alpha < 0.90))
            self.assertGreater(feathered, 500)

        sparkle = _get_sparkle_sprite()
        glow = _get_glow_pulse_sprite()
        self.assertGreater(float(sparkle[sparkle.shape[0] // 2, sparkle.shape[1] // 2, 3]), 0.9)
        self.assertGreater(float(glow[glow.shape[0] // 2, glow.shape[1] // 2, 3]), 0.5)

    def test_burst_spawns_glow_pulse_fan_spread_and_twinkles(self):
        self.first_burst()
        self.assertEqual(len(self.effect._pulses), 1)
        fan_vx_values = [p.fan_vx for p in self.effect._particles]
        rotations = [p.rotation for p in self.effect._particles]
        self.assertLess(min(fan_vx_values), -0.05)
        self.assertGreater(max(fan_vx_values), 0.05)
        self.assertGreater(max(rotations) - min(rotations), 10.0)
        self.assertTrue(all(len(p.twinkles) >= 1 for p in self.effect._particles))

        # GlowPulse draws during lifetime and cleanly expires afterwards
        canvas = np.zeros((240, 240, 3), dtype=np.uint8)
        pulse = GlowPulse((0.5, 0.5), born=0.0, lifetime=0.36)
        pulse.draw(canvas, 0.15)
        self.assertTrue(canvas.any())
        canvas.fill(0)
        pulse.draw(canvas, 0.40)
        self.assertFalse(canvas.any())


if __name__ == "__main__":
    unittest.main()
