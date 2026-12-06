"""Recognize heart gestures and composite animated AR hearts on the camera frame."""

from __future__ import annotations

import math
import random
from dataclasses import dataclass
from functools import lru_cache
from typing import Literal, Sequence

import cv2
import numpy as np

from hand_tracking import FINGER_JOINTS, HandDetection, calculate_angle_deg, distance_2d, has_finite_landmarks


HOLD_SECONDS = 0.4
MAX_FRAME_GAP = 0.30
MISSED_GESTURE_GRACE = 0.15
EMISSION_COOLDOWN = 0.30
MAX_PARTICLES = 48

# Curated BGR palette: pastel pink, rose pink, soft berry red, blush pearl white, coral rose.
HEART_COLORS: tuple[tuple[int, int, int], ...] = (
    (198, 162, 255),  # pastel sakura pink
    (156, 102, 255),  # rose pink
    (118, 76, 246),   # soft berry red
    (242, 232, 255),  # luminous blush white
    (176, 128, 255),  # warm coral pink
)

_SPRITE_SIZE = 128
_SPARKLE_SIZE = 64
_GLOW_SIZE = 128

Point = tuple[float, float]


def _smoothstep(edge0: float, edge1: float, x: np.ndarray | float) -> np.ndarray | float:
    t = np.clip((x - edge0) / max(edge1 - edge0, 1e-6), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def _ease_out_cubic(t: float) -> float:
    clamped = max(0.0, min(1.0, t))
    inv = 1.0 - clamped
    return 1.0 - inv * inv * inv


@lru_cache(maxsize=1)
def _heart_geometry_masks() -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """
    Precompute high-resolution 2D signed distance field and shading masks for a plump,
    rounded heart shape with soft outer glow, 3D pillowy volume, and specular sheen.
    Computed once and shared across all heart color variants.
    """
    coords = np.linspace(-1.28, 1.28, _SPRITE_SIZE, dtype=np.float32)
    u, v = np.meshgrid(coords, coords)

    # Sample a smooth, plump parametric heart curve in normalized sprite space.
    theta = np.linspace(0.0, 2.0 * np.pi, 200, endpoint=False, dtype=np.float32)
    cx = 0.74 * (np.sin(theta) ** 3)
    cy = -(0.60 * np.cos(theta) - 0.235 * np.cos(2.0 * theta) - 0.088 * np.cos(3.0 * theta) - 0.028 * np.cos(4.0 * theta)) - 0.04

    # Vectorized Winding Number / Point-in-Polygon test + exact Euclidean distance to curve.
    dx = u[..., None] - cx[None, None, :]
    dy = v[..., None] - cy[None, None, :]
    min_dist = np.sqrt(np.min(dx * dx + dy * dy, axis=-1))

    # Determine interior sign via vectorized polygon crossing test on the 200-gon.
    cx_next = np.roll(cx, -1)
    cy_next = np.roll(cy, -1)
    cond1 = (cy[None, None, :] > v[..., None]) != (cy_next[None, None, :] > v[..., None])
    slope_x = (cx_next - cx) / np.where(np.abs(cy_next - cy) < 1e-7, 1e-7, cy_next - cy)
    x_intersect = slope_x[None, None, :] * (v[..., None] - cy[None, None, :]) + cx[None, None, :]
    crossings = np.count_nonzero(cond1 & (u[..., None] < x_intersect), axis=-1)
    inside = (crossings % 2) == 1

    # Signed distance (< 0 inside, > 0 outside), offset by -0.075 for extra rounded lobes & tip.
    sdf = np.where(inside, -min_dist, min_dist) - 0.075

    # Antialiased body mask (feathered over ~1.5 pixels, no harsh border).
    body_alpha = (1.0 - _smoothstep(-0.022, 0.022, sdf)).astype(np.float32)

    # Soft outer dreamy glow halo.
    pos_sdf = np.maximum(sdf, 0.0)
    glow_alpha = (
        0.34
        * np.exp(-pos_sdf / 0.145)
        * (1.0 - _smoothstep(0.0, 0.42, pos_sdf))
    ).astype(np.float32)

    # Interior 3D pillowy depth and upper-left directional lighting.
    interior_depth = np.clip(-sdf / 0.34, 0.0, 1.0).astype(np.float32)
    light_grad = np.clip(0.54 - 0.42 * u - 0.48 * v, 0.0, 1.0).astype(np.float32)

    # Soft inner rim translucency near the contour.
    rim_mask = (
        np.exp(-((interior_depth - 0.14) ** 2) / (2.0 * 0.085 ** 2)) * body_alpha
    ).astype(np.float32)

    # Upper-left rotated crescent specular highlight + subtle upper-right catchlight.
    angle = math.radians(-32.0)
    cos_a, sin_a = math.cos(angle), math.sin(angle)
    du = u + 0.27
    dv = v + 0.24
    ru = du * cos_a - dv * sin_a
    rv = du * sin_a + dv * cos_a
    primary_spec = np.exp(-((ru / 0.17) ** 2 + (rv / 0.082) ** 2))
    secondary_spec = 0.38 * np.exp(-(((u - 0.27) / 0.085) ** 2 + ((v + 0.26) / 0.065) ** 2))
    specular_mask = (np.clip(primary_spec + secondary_spec, 0.0, 1.0) * body_alpha * 0.58).astype(np.float32)

    return body_alpha, glow_alpha, interior_depth, light_grad, rim_mask, specular_mask


@lru_cache(maxsize=16)
def _get_heart_sprite(color_bgr: tuple[int, int, int]) -> np.ndarray:
    """
    Build a premultiplied float32 BGRA heart sprite (shape: H x W x 4, values in [0, 255] for BGR
    and [0, 1] for alpha) for the requested BGR color.
    """
    body_alpha, glow_alpha, interior_depth, light_grad, rim_mask, specular_mask = _heart_geometry_masks()

    base = np.array(color_bgr, dtype=np.float32)
    white = np.array((252.0, 248.0, 255.0), dtype=np.float32)
    rose_tint = np.array((175.0, 118.0, 255.0), dtype=np.float32)
    warm_glow = np.clip(base * 0.72 + np.array((198.0, 152.0, 255.0), dtype=np.float32) * 0.28, 0.0, 255.0)
    deep_shade = np.clip(base * 0.78 + rose_tint * 0.22, 0.0, 255.0)
    bright_dome = np.clip(base * 0.62 + white * 0.38, 0.0, 255.0)

    # Combine 3D dome depth + directional lighting + soft rim glow.
    dome_mix = np.clip(0.55 * interior_depth + 0.45 * light_grad, 0.0, 1.0)[..., None]
    body_bgr = deep_shade * (1.0 - dome_mix) + bright_dome * dome_mix
    body_bgr = body_bgr * (1.0 - 0.22 * rim_mask[..., None]) + white * (0.22 * rim_mask[..., None])

    # Add soft specular gloss highlight.
    spec = specular_mask[..., None]
    body_bgr = body_bgr * (1.0 - spec) + white * spec

    # Composite body over outer glow halo into premultiplied BGRA.
    total_alpha = np.clip(body_alpha + glow_alpha * (1.0 - body_alpha), 0.0, 1.0)
    premult_bgr = (
        body_bgr * body_alpha[..., None]
        + warm_glow * (glow_alpha * (1.0 - body_alpha))[..., None]
    )

    sprite = np.empty((_SPRITE_SIZE, _SPRITE_SIZE, 4), dtype=np.float32)
    sprite[..., :3] = np.clip(premult_bgr, 0.0, 255.0)
    sprite[..., 3] = total_alpha
    return sprite


@lru_cache(maxsize=1)
def _get_sparkle_sprite() -> np.ndarray:
    """
    Pre-render a 64x64 premultiplied BGRA 4-point star sparkle sprite with a warm glowing core.
    """
    coords = np.linspace(-1.0, 1.0, _SPARKLE_SIZE, dtype=np.float32)
    u, v = np.meshgrid(coords, coords)
    r = np.sqrt(u * u + v * v)

    core = np.exp(-((r / 0.17) ** 2))
    ray_h = np.exp(-(np.abs(v) / 0.045 + np.abs(u) / 0.38))
    ray_v = np.exp(-(np.abs(u) / 0.045 + np.abs(v) / 0.38))
    halo = 0.28 * np.exp(-r / 0.30) * (1.0 - _smoothstep(0.2, 0.95, r))
    fade_edge = 1.0 - _smoothstep(0.65, 1.0, r)

    intensity = np.clip((core + 0.72 * (ray_h + ray_v) + halo) * fade_edge, 0.0, 1.0)
    core_mask = np.clip(core + 0.5 * (ray_h + ray_v), 0.0, 1.0)[..., None]

    white = np.array((252.0, 248.0, 255.0), dtype=np.float32)
    pink_halo = np.array((215.0, 175.0, 255.0), dtype=np.float32)
    color = pink_halo * (1.0 - core_mask) + white * core_mask

    sprite = np.empty((_SPARKLE_SIZE, _SPARKLE_SIZE, 4), dtype=np.float32)
    sprite[..., :3] = color * intensity[..., None]
    sprite[..., 3] = intensity
    return sprite


@lru_cache(maxsize=1)
def _get_glow_pulse_sprite() -> np.ndarray:
    """
    Pre-render a 128x128 premultiplied BGRA soft radial glow pulse sprite for fingertip bursts.
    """
    coords = np.linspace(-1.0, 1.0, _GLOW_SIZE, dtype=np.float32)
    u, v = np.meshgrid(coords, coords)
    r = np.sqrt(u * u + v * v)

    ring = np.exp(-((r - 0.32) ** 2) / (2.0 * 0.16 ** 2))
    core = np.exp(-((r / 0.38) ** 2))
    falloff = 1.0 - _smoothstep(0.45, 1.0, r)
    alpha = np.clip((0.62 * core + 0.45 * ring) * falloff, 0.0, 1.0)

    inner_color = np.array((245.0, 225.0, 255.0), dtype=np.float32)
    outer_color = np.array((188.0, 130.0, 255.0), dtype=np.float32)
    mix = np.clip(1.0 - r, 0.0, 1.0)[..., None]
    bgr = outer_color * (1.0 - mix) + inner_color * mix

    sprite = np.empty((_GLOW_SIZE, _GLOW_SIZE, 4), dtype=np.float32)
    sprite[..., :3] = bgr * alpha[..., None]
    sprite[..., 3] = alpha
    return sprite


def _composite_premultiplied_sprite(
    frame: np.ndarray,
    sprite: np.ndarray,
    center_x: float,
    center_y: float,
    radius: float,
    opacity: float,
    angle_deg: float = 0.0,
) -> None:
    """
    Transform (scale + rotate) a pre-rendered premultiplied float32 BGRA sprite and
    alpha-composite it onto `frame` at sub-pixel center `(center_x, center_y)`.
    """
    if opacity <= 0.004 or radius < 1.2:
        return

    height, width = frame.shape[:2]
    half_ext = radius * 1.32 + 1.5
    x0 = max(0, math.floor(center_x - half_ext))
    x1 = min(width, math.ceil(center_x + half_ext))
    y0 = max(0, math.floor(center_y - half_ext))
    y1 = min(height, math.ceil(center_y + half_ext))
    if x1 <= x0 or y1 <= y0:
        return

    roi_w = x1 - x0
    roi_h = y1 - y0
    src_h, src_w = sprite.shape[:2]
    src_cx = (src_w - 1) * 0.5
    src_cy = (src_h - 1) * 0.5

    scale = max((2.0 * radius) / src_w, 1e-4)
    rad = math.radians(angle_deg)
    cos_a = math.cos(rad) * scale
    sin_a = math.sin(rad) * scale

    dst_cx = center_x - x0
    dst_cy = center_y - y0

    # Affine matrix mapping source sprite center to destination ROI center.
    matrix = np.array(
        [
            [cos_a, -sin_a, dst_cx - cos_a * src_cx + sin_a * src_cy],
            [sin_a, cos_a, dst_cy - sin_a * src_cx - cos_a * src_cy],
        ],
        dtype=np.float32,
    )

    warped = cv2.warpAffine(
        sprite,
        matrix,
        (roi_w, roi_h),
        flags=cv2.INTER_LINEAR,
        borderMode=cv2.BORDER_CONSTANT,
        borderValue=(0.0, 0.0, 0.0, 0.0),
    )

    alpha = warped[..., 3:4] * float(opacity)
    premult_bgr = warped[..., :3] * float(opacity)

    target = frame[y0:y1, x0:x1]
    blended = target.astype(np.float32) * (1.0 - alpha) + premult_bgr
    np.clip(blended, 0.0, 255.0, out=blended)
    target[:] = blended.astype(np.uint8)


# Pre-warm default palette sprites at module load (~5ms total).
for _c in HEART_COLORS:
    _get_heart_sprite(_c)
_get_sparkle_sprite()
_get_glow_pulse_sprite()


@dataclass(frozen=True)
class HeartGesture:
    kind: Literal["finger", "two-hand"]
    anchor: Point  # Normalized coordinates in the displayed frame.
    hand_scale: float  # Projected palm size in units of frame height.


def _vector(start: Point, end: Point) -> Point:
    return end[0] - start[0], end[1] - start[1]


def _dot(a: Point, b: Point) -> float:
    return a[0] * b[0] + a[1] * b[1]


def _cross(a: Point, b: Point) -> float:
    return a[0] * b[1] - a[1] * b[0]


def _midpoint(a: Point, b: Point) -> Point:
    return (a[0] + b[0]) / 2, (a[1] + b[1]) / 2


def _finger_heart(points: list[Point], palm: float) -> Point | None:
    wrist, thumb_base, thumb_tip = points[0], points[2], points[4]
    index_base, index_pip, index_dip, index_tip = points[5:9]
    index_axis = _vector(index_base, index_tip)
    index_length = math.hypot(*index_axis)
    index_angle = calculate_angle_deg(index_base, index_pip, index_dip)
    if (
        index_length < 0.40 * palm
        or index_angle < 110
        or calculate_angle_deg(index_pip, index_dip, index_tip) < 125
        or distance_2d(wrist, index_tip) < 1.04 * palm
    ):
        return None

    # In the gesture the thumb rises across the distal part of the index finger.
    thumb_axis = _vector(thumb_base, thumb_tip)
    tip_separation = distance_2d(thumb_tip, index_tip) / palm
    thumb_projection = _dot(_vector(index_base, thumb_tip), index_axis) / index_length**2
    thumb_reach = distance_2d(wrist, thumb_tip) - distance_2d(wrist, index_base)
    if not 0.05 <= tip_separation <= 0.71 or thumb_reach < 0.06 * palm:
        return None

    # A folded hand keeps at least two fingertips visibly behind their PIP joints.
    # The third finger may be foreshortened or a little loose.
    extension = []
    for name in ("middle", "ring", "pinky"):
        _, pip, _, tip = FINGER_JOINTS[name]
        extension.append(distance_2d(wrist, points[tip]) - distance_2d(wrist, points[pip]))
    if sum(reach <= -0.08 * palm for reach in extension) < 2 or max(extension) > 0.24 * palm:
        return None

    # The projected axes should cross before the tips. At oblique angles the
    # tips can appear side by side, with the index still relatively straight.
    determinant = _cross(thumb_axis, index_axis)
    if abs(determinant) > 0.015 * palm**2:
        between_bases = _vector(thumb_base, index_base)
        thumb_crossing = _cross(between_bases, index_axis) / determinant
        index_crossing = _cross(between_bases, thumb_axis) / determinant
        if 0.10 <= thumb_crossing <= 0.98 and 0.12 <= index_crossing <= 0.91:
            return _midpoint(thumb_tip, index_tip)

    thumb_beside_index = 0.46 <= thumb_projection <= 1.18 and thumb_reach >= 0.23 * palm
    tips_separated = tip_separation >= 0.13 or (index_angle >= 150 and thumb_projection <= 0.94)
    if thumb_beside_index and tips_separated and index_angle >= 124:
        return _midpoint(thumb_tip, index_tip)
    return None


def _two_hand_heart(first: list[Point], second: list[Point], palm: float) -> Point | None:
    if max(distance_2d(first[4], second[4]), distance_2d(first[8], second[8])) > 0.35 * palm:
        return None

    bottom = _midpoint(first[4], second[4])
    top = _midpoint(first[8], second[8])
    height = distance_2d(bottom, top)
    if not 0.31 * palm <= height <= 1.70 * palm:
        return None

    axis = _vector(bottom, top)
    # Project each wrist onto the sideways axis, then require both hands to arc
    # outward from the center line before their index fingers and thumbs meet it.
    wrist_sides = [_cross(axis, _vector(bottom, hand[0])) / height for hand in (first, second)]
    if wrist_sides[0] * wrist_sides[1] >= 0 or min(map(abs, wrist_sides)) < 0.55 * palm:
        return None

    for hand, wrist_side in zip((first, second), wrist_sides):
        outward = math.copysign(1.0, wrist_side)
        index_side = outward * _cross(axis, _vector(bottom, hand[6])) / height
        thumb_side = outward * _cross(axis, _vector(bottom, hand[2])) / height
        if min(index_side, thumb_side) < 0.16 * palm or calculate_angle_deg(*hand[5:8]) > 169:
            return None
    return top


def detect_heart_gestures(hands: Sequence[HandDetection], aspect_ratio: float) -> list[HeartGesture]:
    """Detect projected heart shapes without relying on handedness or finger counts."""
    ready_hands: list[tuple[list[Point], float]] = []
    for hand in hands:
        landmarks = hand.landmarks
        if not has_finite_landmarks(landmarks):
            continue
        if not all(0 <= landmarks[i].x <= 1 and 0 <= landmarks[i].y <= 1 for i in (0, 4, 8)):
            continue
        # Convert x and y to the same units for angles, distance and mirroring.
        points = [(p.x * aspect_ratio, p.y) for p in landmarks]
        palm_length = distance_2d(points[0], points[9])
        palm = max(palm_length, distance_2d(points[5], points[17]))
        if palm >= 0.035 and palm_length >= 0.020:
            ready_hands.append((points, palm))

    if len(ready_hands) == 2:
        (first, first_palm), (second, second_palm) = ready_hands
        if min(first_palm, second_palm) >= 0.57 * max(first_palm, second_palm):
            palm = (first_palm + second_palm) / 2
            top = _two_hand_heart(first, second, palm)
            if top is not None:
                return [HeartGesture("two-hand", (top[0] / aspect_ratio, top[1]), palm)]

    gestures = []
    for points, palm in ready_hands:
        anchor = _finger_heart(points, palm)
        if anchor is not None:
            gestures.append(HeartGesture("finger", (anchor[0] / aspect_ratio, anchor[1]), palm))
    return gestures


@dataclass(frozen=True)
class GlowPulse:
    """Brief, subtle radial glow pulse originating at the fingertips when hearts burst."""
    origin: Point
    born: float
    lifetime: float = 0.36
    base_radius: float = 0.042
    peak_opacity: float = 0.42

    def draw(self, frame: np.ndarray, now: float) -> None:
        age = now - self.born
        if age < 0.0 or age >= self.lifetime:
            return
        height, width = frame.shape[:2]
        progress = age / self.lifetime
        scale = 0.45 + 0.85 * _ease_out_cubic(progress)
        opacity = self.peak_opacity * math.sin(progress * math.pi) * (1.0 - 0.35 * progress)
        radius = max(4.0, self.base_radius * height * scale)
        _composite_premultiplied_sprite(
            frame=frame,
            sprite=_get_glow_pulse_sprite(),
            center_x=self.origin[0] * width,
            center_y=self.origin[1] * height,
            radius=radius,
            opacity=opacity,
        )


@dataclass(frozen=True)
class HeartParticle:
    origin: Point
    born: float
    lifetime: float
    size: float
    drift: float
    rise: float
    phase: float
    color: tuple[int, int, int]
    rotation: float = 0.0
    spin: float = 0.0
    peak_opacity: float = 0.94
    fan_vx: float = 0.0
    fan_vy: float = 0.0
    twinkles: tuple[tuple[float, float, float, float], ...] = ()

    def draw(self, frame: np.ndarray, now: float) -> None:
        age = now - self.born
        if age < 0.0 or age >= self.lifetime:
            return

        height, width = frame.shape[:2]
        progress = min(max(age / self.lifetime, 0.0), 1.0)

        # Outward fan burst impulse that smoothly decelerates into buoyant upward drift.
        fan_decay = (1.0 - math.exp(-4.8 * age)) / 4.8
        sway = 0.015 * (math.sin(self.phase + age * 4.2) - math.sin(self.phase))

        x = self.origin[0] * width + (self.drift * age + self.fan_vx * fan_decay + sway) * height
        y = (self.origin[1] - self.rise * age - self.fan_vy * fan_decay) * height

        # Smooth cubic ease-out bloom on entry + gentle taper toward end of life.
        entry_bloom = 0.50 + 0.50 * _ease_out_cubic(min(age / 0.22, 1.0))
        exit_taper = 1.0 - 0.26 * (progress * progress)
        scale = entry_bloom * exit_taper
        radius = max(2.0, self.size * height * scale)

        # Smooth fade-in and fade-out opacity curve.
        fade_in = 0.42 + 0.58 * float(_smoothstep(0.0, 0.12, age))
        fade_out = (1.0 - progress) ** 1.38
        opacity = self.peak_opacity * fade_in * fade_out

        # Gentle floating tilt oscillation.
        angle_deg = (
            self.rotation
            + self.spin * age
            + 7.5 * math.sin(self.phase + age * 3.4)
        )

        _composite_premultiplied_sprite(
            frame=frame,
            sprite=_get_heart_sprite(self.color),
            center_x=x,
            center_y=y,
            radius=radius,
            opacity=opacity,
            angle_deg=angle_deg,
        )

        # Render small twinkling star particles orbiting around the heart.
        if self.twinkles and radius >= 5.0:
            sparkle_sprite = _get_sparkle_sprite()
            for rel_angle, dist_mult, twinkle_freq, twinkle_phase in self.twinkles:
                orbit_angle = rel_angle + 0.45 * age
                orbit_dist = radius * dist_mult * (0.88 + 0.18 * progress)
                sx = x + math.cos(orbit_angle) * orbit_dist
                sy = y + math.sin(orbit_angle) * orbit_dist
                twinkle_wave = 0.25 + 0.75 * (math.sin(twinkle_phase + age * twinkle_freq) ** 2)
                sparkle_opacity = opacity * 0.85 * twinkle_wave
                sparkle_radius = max(2.0, radius * 0.34 * (0.75 + 0.25 * twinkle_wave))
                _composite_premultiplied_sprite(
                    frame=frame,
                    sprite=sparkle_sprite,
                    center_x=sx,
                    center_y=sy,
                    radius=sparkle_radius,
                    opacity=sparkle_opacity,
                )


class HeartEffect:
    def __init__(self, rng: random.Random | None = None) -> None:
        self.enabled = True
        self._rng = rng if rng is not None else random.Random()
        self._particles: list[HeartParticle] = []
        self._pulses: list[GlowPulse] = []
        self._gesture: HeartGesture | None = None
        self._held_since = 0.0
        self._last_seen = -math.inf
        self._last_emission = -math.inf
        self._missed = False
        self._has_burst = False

    def clear_gesture(self) -> None:
        self._gesture = None
        self._missed = False
        self._has_burst = False

    def toggle(self) -> None:
        self.enabled = not self.enabled
        self.clear_gesture()
        self._particles.clear()
        self._pulses.clear()
        self._last_emission = -math.inf

    def render(self, frame: np.ndarray, hands: Sequence[HandDetection], now: float) -> None:
        """Advance the gesture and draw glow pulses + particles using a monotonic frame timestamp."""
        if not self.enabled:
            return

        height, width = frame.shape[:2]
        aspect_ratio = width / height
        self._particles = [p for p in self._particles if now - p.born < p.lifetime]
        self._pulses = [g for g in self._pulses if now - g.born < g.lifetime]
        self._update_gesture(detect_heart_gestures(hands, aspect_ratio), aspect_ratio, now)
        for pulse in self._pulses:
            pulse.draw(frame, now)
        for particle in self._particles:
            particle.draw(frame, now)

    def _update_gesture(self, candidates: list[HeartGesture], aspect: float, now: float) -> None:
        elapsed = now - self._last_seen
        if not candidates:
            # A brief landmark dropout pauses the hold. Only detected frames can emit.
            if elapsed > MISSED_GESTURE_GRACE:
                self.clear_gesture()
            else:
                self._missed = True
            return

        previous = self._gesture
        selected = candidates[0]
        max_gap = MISSED_GESTURE_GRACE if self._missed else MAX_FRAME_GAP
        if previous is not None and elapsed <= max_gap:
            def movement(candidate: HeartGesture) -> float:
                dx, dy = _vector(previous.anchor, candidate.anchor)
                return math.hypot(dx * aspect, dy)

            selected = min(candidates, key=movement)
            if selected.kind != previous.kind or movement(selected) > previous.hand_scale:
                self.clear_gesture()
        else:
            self.clear_gesture()

        if self._gesture is None:
            self._held_since = now
        elif self._missed:
            self._held_since += elapsed
        self._missed = False
        self._gesture = selected
        self._last_seen = now

        if now - self._held_since < HOLD_SECONDS or now - self._last_emission < EMISSION_COOLDOWN:
            return

        is_initial_burst = not self._has_burst
        count = self._rng.randint(2, 4) if self._has_burst else self._rng.randint(9, 14)
        self._spawn(selected, count, aspect, now, is_burst=is_initial_burst)
        self._last_emission = now
        self._has_burst = True

    def _spawn(
        self,
        gesture: HeartGesture,
        count: int,
        aspect: float,
        now: float,
        is_burst: bool = False,
    ) -> None:
        rng = self._rng
        x, y = gesture.anchor
        available = MAX_PARTICLES - len(self._particles)
        to_spawn = min(count, available)
        if to_spawn <= 0:
            return

        # Brief, subtle fingertip glow pulse when hearts emit.
        if len(self._pulses) < 4:
            pulse_radius = min(0.055, max(0.022, gesture.hand_scale * (0.28 if is_burst else 0.20)))
            self._pulses.append(
                GlowPulse(
                    origin=(x, y),
                    born=now,
                    lifetime=0.38 if is_burst else 0.28,
                    base_radius=pulse_radius,
                    peak_opacity=0.44 if is_burst else 0.26,
                )
            )

        spread = min(0.022, 0.16 * gesture.hand_scale)
        max_fan_angle = math.radians(64.0 if is_burst else 30.0)

        for idx in range(to_spawn):
            # Stratified fan angles so burst hearts spread evenly in a graceful fan arc.
            if to_spawn > 1:
                base_frac = (idx / (to_spawn - 1)) * 2.0 - 1.0
                jitter = rng.uniform(-0.14, 0.14)
                fan_angle = max(-1.0, min(1.0, base_frac + jitter)) * max_fan_angle
            else:
                fan_angle = rng.uniform(-max_fan_angle, max_fan_angle)

            if is_burst:
                fan_speed = rng.uniform(0.32, 0.48) if (idx % 2 == 0) else rng.uniform(0.16, 0.30)
            else:
                fan_speed = rng.uniform(0.08, 0.18)
            fan_vx = math.sin(fan_angle) * fan_speed
            fan_vy = math.cos(fan_angle) * fan_speed * 0.72

            # Delicate, balanced sizes (avoiding oversized emoji hearts).
            size_mult = rng.uniform(0.10, 0.23) if is_burst else rng.uniform(0.11, 0.21)
            heart_size = min(0.032, max(0.010, gesture.hand_scale * size_mult))

            # 1 to 2 small twinkling sparkle satellites around the heart.
            num_twinkles = 2 if (idx % 2 == 0) else 1
            twinkles = tuple(
                (
                    rng.uniform(0.0, 2.0 * math.pi),
                    rng.uniform(0.85, 1.35),
                    rng.uniform(9.0, 15.0),
                    rng.uniform(0.0, 2.0 * math.pi),
                )
                for _ in range(num_twinkles)
            )

            self._particles.append(
                HeartParticle(
                    origin=(
                        x + rng.uniform(-spread, spread) / aspect,
                        y + rng.uniform(-0.45, 0.20) * spread,
                    ),
                    born=now,
                    lifetime=rng.uniform(1.15, 1.75),
                    size=heart_size,
                    drift=math.sin(fan_angle) * rng.uniform(0.04, 0.10) + rng.uniform(-0.03, 0.03),
                    rise=rng.uniform(0.16, 0.28),
                    phase=rng.uniform(0.0, 2.0 * math.pi),
                    color=HEART_COLORS[(idx + rng.randint(0, len(HEART_COLORS) - 1)) % len(HEART_COLORS)],
                    rotation=math.degrees(fan_angle) * 0.42 + rng.uniform(-12.0, 12.0),
                    spin=rng.uniform(-16.0, 16.0),
                    peak_opacity=rng.uniform(0.82, 0.96),
                    fan_vx=fan_vx,
                    fan_vy=fan_vy,
                    twinkles=twinkles,
                )
            )
