"""
Butterfly Magic AR Effect (Dreamy Glowing Butterflies Emerging from an Open Hand).

Controlled by keyboard shortcut 'B'.

Features:
- Detects one visible hand in a graceful open-hand / open-palm pose (>= 4 extended fingers)
  after ~0.35s of stable detection.
- Respects gesture priority: yields gracefully if Two-Hand 3D Cube, Heart gestures, or
  One-Hand L-Gesture activates.
- Spawns a soft glowing energy point near the upper palm, emits an initial burst of 3-5
  butterflies, and gently emits 1-2 butterflies while the hand remains active (capped at 14).
- Pre-renders 5 high-resolution (128x128) premultiplied float32 BGRA butterfly sprites
  in cyan, neon blue, violet, pink-purple, and soft white with soft outer bloom.
- Animates smooth 3D wing flapping via anisotropic affine scaling along the wingspan axis,
  soft spiral emergence, loose hand-following swarm motion, light wingtip trails, and
  graceful dissolution into twinkling sparkles when fading out.
"""

from __future__ import annotations

import math
import random
from dataclasses import dataclass, field
from functools import lru_cache
from typing import Literal, Optional, Sequence, Tuple

import cv2
import numpy as np

from energy_box_effects import detect_energy_box_pose
from hand_tracking import FINGER_JOINTS, HandDetection, calculate_angle_deg, distance_2d, has_finite_landmarks
from heart_effects import detect_heart_gestures
from portal_effects import detect_l_gesture


Point = Tuple[float, float]
ButterflyState = Literal["idle", "active", "fading"]

# Timing & cap constants
HOLD_SECONDS = 0.35             # 0.3-0.5s stable open-hand detection before activation
MISSED_GESTURE_GRACE = 0.18
MAX_FRAME_GAP = 0.35
EMISSION_COOLDOWN = 0.28
FADE_OUT_DURATION = 0.55
MAX_BUTTERFLIES = 14
MAX_SPARKLES = 28
_SPRITE_SIZE = 128
_SPARKLE_SIZE = 36

# Dreamy Magical Color Palettes (BGR): (inner_wing_bgr, outer_rim_bgr)
BUTTERFLY_PALETTES: Tuple[Tuple[Tuple[int, int, int], Tuple[int, int, int]], ...] = (
    ((255, 200, 55), (255, 245, 130)),   # 0: Electric Cyan & Soft Ice White
    ((255, 145, 45), (255, 220, 95)),    # 1: Celestial Neon Blue & Cyan
    ((238, 95, 180), (252, 185, 235)),   # 2: Amethyst Violet & Lavender
    ((215, 115, 250), (242, 195, 255)),  # 3: Dreamy Pink-Purple & Rose
    ((250, 235, 210), (255, 252, 248)),  # 4: Moonlight Pearl White & Cyan Glow
)

SOFT_WHITE = (255, 253, 246)


def _clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, val))


def _smoothstep(edge0: float, edge1: float, x: np.ndarray | float) -> np.ndarray | float:
    t = np.clip((x - edge0) / max(edge1 - edge0, 1e-6), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def _ease_out_cubic(t: float) -> float:
    c = _clamp(t, 0.0, 1.0)
    inv = 1.0 - c
    return 1.0 - inv * inv * inv


@lru_cache(maxsize=1)
def _butterfly_geometry_masks(size: int = _SPRITE_SIZE) -> Tuple[np.ndarray, ...]:
    """
    Precompute high-resolution 2D masks for a graceful 4-winged butterfly (upper forewings,
    lower hindwings, slender glowing thorax/body, delicate wing veins, and soft outer bloom).
    Local coordinates (u, v) in [-1.15, 1.15]^2 with head pointing toward -v (upward).
    """
    coords = np.linspace(-1.15, 1.15, size, dtype=np.float32)
    u, v = np.meshgrid(coords, coords)

    # Shift thorax center slightly downward so upper forewings sweep grandly upward
    vc = v - 0.06
    abs_u = np.maximum(np.abs(u), 1e-5)
    r = np.hypot(abs_u, vc)

    # Angle alpha in [0, pi] measured from the top vertical axis (-v)
    cos_alpha = np.clip(-vc / np.maximum(r, 1e-5), -1.0, 1.0)
    alpha = np.arccos(cos_alpha)

    # Forewing (upper wing) lobe peaking at ~58 deg from top axis
    r_fore = 0.96 * np.exp(-((alpha - 0.32 * np.pi) ** 2) / (2.0 * (0.20 * np.pi) ** 2))
    # Hindwing (lower wing) lobe peaking at ~132 deg from top axis
    r_hind = 0.66 * np.exp(-((alpha - 0.73 * np.pi) ** 2) / (2.0 * (0.16 * np.pi) ** 2))

    # Smooth Lp-norm union of forewing and hindwing lobes, pinched cleanly along central body axis
    sin_pinch = np.maximum(np.sin(alpha), 0.0) ** 0.36
    scallop = 1.0 + 0.025 * np.cos(12.0 * alpha)
    r_wing = ((r_fore ** 3.2 + r_hind ** 3.2) ** (1.0 / 3.2)) * sin_pinch * scallop

    # Signed radial distance to wing margin (< 0 inside wing, > 0 outside)
    sdf = r - r_wing
    rho = r / np.maximum(r_wing, 1e-4)

    # Antialiased wing membrane coverage (feathered across boundary, zero harsh outlines)
    wing_body = (1.0 - _smoothstep(-0.025, 0.025, sdf)).astype(np.float32)

    # Soft dreamy outer bloom halo around the wings
    pos_sdf = np.maximum(sdf, 0.0)
    outer_glow = (
        0.38
        * np.exp(-pos_sdf / 0.14)
        * (1.0 - _smoothstep(0.0, 0.38, pos_sdf))
    ).astype(np.float32)

    # Luminous wing margin rim & subtle radial vein iridescence
    rim_mask = (
        np.exp(-((rho - 0.84) ** 2) / (2.0 * 0.11 ** 2)) * wing_body
    ).astype(np.float32)
    vein_shimmer = (
        (0.5 + 0.5 * np.cos(7.0 * alpha) ** 2)
        * _smoothstep(0.15, 0.85, rho)
        * wing_body
    ).astype(np.float32)

    # Semi-transparent inner wing membrane (lighter and more translucent near center, glowing at rim)
    membrane_alpha = (
        wing_body * (0.48 + 0.38 * _smoothstep(0.18, 0.92, rho) + 0.14 * vein_shimmer)
    ).astype(np.float32)

    # Slender glowing body/thorax along u = 0
    body_core = (
        np.exp(-((u / 0.036) ** 2 + ((v - 0.02) / 0.28) ** 2))
    ).astype(np.float32)

    return membrane_alpha, outer_glow, rim_mask, vein_shimmer, body_core


@lru_cache(maxsize=8)
def _get_butterfly_sprite(palette_idx: int) -> np.ndarray:
    """
    Build a 128x128 premultiplied float32 BGRA butterfly sprite for `palette_idx`.
    """
    membrane_alpha, outer_glow, rim_mask, vein_shimmer, body_core = _butterfly_geometry_masks()
    inner_bgr, rim_bgr = BUTTERFLY_PALETTES[palette_idx % len(BUTTERFLY_PALETTES)]

    c_inner = np.array(inner_bgr, dtype=np.float32)
    c_rim = np.array(rim_bgr, dtype=np.float32)
    c_white = np.array(SOFT_WHITE, dtype=np.float32)

    # Blend wing membrane from inner hue to luminous rim + delicate white-tinted veins & body
    rim_w = np.clip(rim_mask + 0.35 * vein_shimmer, 0.0, 1.0)[..., None]
    wing_col = c_inner * (1.0 - rim_w) + c_rim * rim_w
    white_w = np.clip(body_core + 0.28 * rim_mask, 0.0, 1.0)[..., None]
    wing_col = wing_col * (1.0 - white_w) + c_white * white_w

    fg_alpha = np.clip(membrane_alpha + body_core * (1.0 - membrane_alpha), 0.0, 1.0)
    total_alpha = np.clip(fg_alpha + outer_glow * (1.0 - fg_alpha), 0.0, 1.0)

    glow_col = 0.65 * c_inner + 0.35 * c_rim
    premult_bgr = (
        wing_col * fg_alpha[..., None]
        + glow_col * (outer_glow * (1.0 - fg_alpha))[..., None]
    )

    sprite = np.empty((_SPRITE_SIZE, _SPRITE_SIZE, 4), dtype=np.float32)
    sprite[..., :3] = np.clip(premult_bgr, 0.0, 255.0)
    sprite[..., 3] = total_alpha
    return sprite


@lru_cache(maxsize=1)
def _get_magic_sparkle_sprite(size: int = _SPARKLE_SIZE) -> np.ndarray:
    """Pre-render a 36x36 premultiplied float32 BGRA glowing fairy-dust sparkle sprite."""
    coords = np.linspace(-1.0, 1.0, size, dtype=np.float32)
    u, v = np.meshgrid(coords, coords)
    r = np.hypot(u, v)

    core = np.exp(-((r / 0.20) ** 2))
    rays = 0.55 * (
        np.exp(-(np.abs(u) / 0.048 + np.abs(v) / 0.44))
        + np.exp(-(np.abs(v) / 0.048 + np.abs(u) / 0.44))
    )
    fade = 1.0 - _smoothstep(0.55, 1.0, r)
    halo = 0.35 * np.exp(-((r / 0.50) ** 2)) * fade
    alpha = np.clip((core + rays + halo) * fade, 0.0, 1.0)

    c_white = np.array(SOFT_WHITE, dtype=np.float32)
    c_cyan = np.array((255.0, 225.0, 145.0), dtype=np.float32)
    mix = np.clip(core + 0.35 * rays, 0.0, 1.0)[..., None]
    bgr = c_cyan * (1.0 - mix) + c_white * mix

    tex = np.empty((size, size, 4), dtype=np.float32)
    tex[..., :3] = bgr * alpha[..., None]
    tex[..., 3] = alpha
    return tex


# Pre-warm all 5 butterfly sprites and sparkle sprite at module import time (~8ms total)
for _idx in range(len(BUTTERFLY_PALETTES)):
    _get_butterfly_sprite(_idx)
_get_magic_sparkle_sprite()


@dataclass(frozen=True)
class OpenHandCandidate:
    """Detected one-hand graceful open-palm pose for summoning butterflies."""
    spawn_origin: Point   # Normalized (x, y) near upper palm / fingertips
    palm_center: Point    # Normalized (x, y) of palm center
    hand_scale: float     # Projected palm size in frame-height units
    extended_fingers: int
    hand_label: str


def detect_butterfly_hand(
    hands: Sequence[HandDetection],
    aspect_ratio: float,
) -> Optional[OpenHandCandidate]:
    """
    Detect a single visible hand in an open-palm or graceful open-hand pose:
    - Exactly 1 hand visible (yields to two-hand effects when 2 hands are present).
    - Not forming a heart gesture or L-gesture.
    - At least 4 extended fingers (middle, ring, and pinky extended along with index/thumb).
    """
    if len(hands) != 1:
        return None

    hand = hands[0]
    lms = hand.landmarks
    if not has_finite_landmarks(lms):
        return None
    if not all(-0.05 <= lms[i].x <= 1.05 and -0.05 <= lms[i].y <= 1.05 for i in (0, 5, 8, 9, 12, 13, 16, 17, 20)):
        return None

    # Yield to higher-priority one-hand gestures (Finger-Heart or L-Gesture)
    if detect_heart_gestures(hands, aspect_ratio):
        return None
    if detect_l_gesture(hands, aspect_ratio, allow_partial=False) is not None:
        return None

    pts = [(p.x * aspect_ratio, p.y) for p in lms]
    wrist = pts[0]
    palm_len = distance_2d(wrist, pts[9])
    palm_wid = distance_2d(pts[5], pts[17])
    palm = max(palm_len, palm_wid)
    if palm < 0.035 or palm_len < 0.020:
        return None

    # Check extended fingers for graceful open-palm pose (index, middle, ring, pinky + optional thumb)
    extended_long = 0
    for fname in ("index", "middle", "ring", "pinky"):
        mcp_i, pip_i, dip_i, tip_i = FINGER_JOINTS[fname]
        pip_ang = calculate_angle_deg(pts[mcp_i], pts[pip_i], pts[dip_i])
        dip_ang = calculate_angle_deg(pts[pip_i], pts[dip_i], pts[tip_i])
        tip_reach = distance_2d(wrist, pts[tip_i]) - distance_2d(wrist, pts[pip_i])
        if pip_ang >= 132.0 and dip_ang >= 120.0 and tip_reach > 0.10 * palm:
            extended_long += 1

    # Require at least 3 of the 4 long fingers extended AND middle + ring extended (open hand, not L or peace sign)
    mid_reach = distance_2d(wrist, pts[12]) - distance_2d(wrist, pts[10])
    ring_reach = distance_2d(wrist, pts[16]) - distance_2d(wrist, pts[14])
    if extended_long < 3 or mid_reach <= 0.10 * palm or ring_reach <= 0.08 * palm:
        return None

    thumb_out = distance_2d(pts[4], pts[17]) > distance_2d(pts[3], pts[17]) + 0.05 * palm_wid
    total_extended = extended_long + (1 if thumb_out else 0)
    if total_extended < 4:
        return None

    # Palm center and magical emergence point (slightly toward the upper palm / fingertips)
    palm_cx = 0.20 * (lms[0].x + lms[5].x + lms[9].x + lms[13].x + lms[17].x)
    palm_cy = 0.20 * (lms[0].y + lms[5].y + lms[9].y + lms[13].y + lms[17].y)
    tips_cx = 0.25 * (lms[8].x + lms[12].x + lms[16].x + lms[20].x)
    tips_cy = 0.25 * (lms[8].y + lms[12].y + lms[16].y + lms[20].y)

    spawn_x = _clamp(0.62 * palm_cx + 0.38 * tips_cx, 0.04, 0.96)
    spawn_y = _clamp(0.62 * palm_cy + 0.38 * tips_cy, 0.04, 0.96)

    return OpenHandCandidate(
        spawn_origin=(spawn_x, spawn_y),
        palm_center=(_clamp(palm_cx, 0.04, 0.96), _clamp(palm_cy, 0.04, 0.96)),
        hand_scale=palm,
        extended_fingers=total_extended,
        hand_label=hand.label,
    )


@dataclass
class SparkleParticle:
    """Glowing fairy-dust sparkle emitted by butterfly wingtips or dissolving butterflies."""
    x: float
    y: float
    vx: float
    vy: float
    born: float
    lifetime: float
    size: float
    phase: float
    color: Tuple[int, int, int]


@dataclass
class ButterflyParticle:
    """
    A single animated glowing butterfly with 3D wing-flapping phase, spiral-to-free flight
    dynamics, smooth hand-following responsiveness, and a short glowing wingtip trail.
    """
    x: float                # Normalized display X in [0, 1]
    y: float                # Normalized display Y in [0, 1]
    vx: float               # Velocity X (normalized units / sec)
    vy: float               # Velocity Y (normalized units / sec)
    born: float
    lifetime: float
    size: float             # Wing radius as fraction of frame height
    flap_freq: float        # Wingbeats per second (2.5 - 4.2 Hz)
    flap_phase: float
    orbit_angle: float
    orbit_speed: float
    outward_vx: float
    lift_vy: float
    hover_phase: float
    palette_idx: int
    heading_rad: float = 0.0
    last_update: float = 0.0
    trail: list[Point] = field(default_factory=list)
    dissolved: bool = False

    def step(
        self,
        now: float,
        hand_anchor: Point,
        hand_vel: Point,
        hand_active: bool,
        aspect_ratio: float,
    ) -> None:
        """Advance butterfly position with orbit-to-drift flight and loose hand following."""
        dt = _clamp(now - self.last_update, 0.0, 0.08) if self.last_update > 0.0 else 0.016
        self.last_update = now
        age = max(0.0, now - self.born)

        # Record trail sample every ~35ms (keep last 4 positions for light wingtip trail)
        if not self.trail or math.hypot((self.x - self.trail[-1][0]) * aspect_ratio, self.y - self.trail[-1][1]) > 0.014:
            self.trail.append((self.x, self.y))
            if len(self.trail) > 4:
                self.trail.pop(0)

        # Phase 1 (0..0.55s): soft spiral orbit near the hand; Phase 2 (>0.55s): spread outward & upward
        orbit_weight = math.exp(-age / 0.55)
        orb_ang = self.orbit_angle + age * self.orbit_speed
        orbit_vx = -math.sin(orb_ang) * self.orbit_speed * 0.055 * orbit_weight
        orbit_vy = math.cos(orb_ang) * self.orbit_speed * 0.045 * orbit_weight

        # Gentle hovering sinusoidal wave
        hover_vx = 0.055 * math.cos(self.hover_phase + age * 3.2)
        hover_vy = 0.032 * math.sin(self.hover_phase * 1.3 + age * 4.1)

        # Loose hand-following velocity & soft spring pull toward moving hand
        follow_vx = 0.0
        follow_vy = 0.0
        if hand_active:
            follow_strength = 0.25 + 0.45 * math.exp(-age / 1.1)
            follow_vx = hand_vel[0] * follow_strength + (hand_anchor[0] - self.x) * (0.38 * orbit_weight)
            follow_vy = hand_vel[1] * follow_strength + (hand_anchor[1] - self.y) * (0.38 * orbit_weight)

        target_vx = (self.outward_vx + orbit_vx + hover_vx) / max(aspect_ratio, 1.0) + follow_vx
        target_vy = -self.lift_vy + orbit_vy + hover_vy + follow_vy

        # Smooth velocity inertia
        blend = _clamp(dt * 7.5, 0.1, 1.0)
        self.vx += blend * (target_vx - self.vx)
        self.vy += blend * (target_vy - self.vy)

        self.x += self.vx * dt
        self.y += self.vy * dt

        # Smoothly orient butterfly heading toward its 2D screen velocity vector
        screen_vx = self.vx * aspect_ratio
        screen_vy = self.vy
        speed = math.hypot(screen_vx, screen_vy)
        if speed > 0.015:
            # In sprite space, head points along -v (angle -pi/2), so rotation angle is atan2(vy, vx) + pi/2
            desired_heading = math.atan2(screen_vy, screen_vx) + 0.5 * math.pi
            diff = (desired_heading - self.heading_rad + math.pi) % (2.0 * math.pi) - math.pi
            self.heading_rad += _clamp(dt * 9.0, 0.1, 0.65) * diff


class ButterflyEffect:
    """
    Dreamy Butterfly Magic AR Effect summoned by a single open hand.
    Controlled by keyboard shortcut 'B'.
    """

    def __init__(self, rng: Optional[random.Random] = None) -> None:
        self.enabled: bool = True
        self._rng: random.Random = rng if rng is not None else random.Random()
        self.state: ButterflyState = "idle"
        self._held_since: Optional[float] = None
        self._last_seen: float = -math.inf
        self._last_emission: float = -math.inf
        self._fade_started: float = -math.inf
        self._missed: bool = False
        self._has_initial_burst: bool = False

        # Smoothed hand spawn anchor & velocity
        self._anchor: Point = (0.5, 0.55)
        self._prev_anchor: Point = (0.5, 0.55)
        self._hand_vel: Point = (0.0, 0.0)
        self._hand_scale: float = 0.16
        self._last_step_time: float = -math.inf

        self._butterflies: list[ButterflyParticle] = []
        self._sparkles: list[SparkleParticle] = []

    def clear(self) -> None:
        """Reset gesture hold state and clear particles immediately."""
        self.state = "idle"
        self._held_since = None
        self._last_seen = -math.inf
        self._last_emission = -math.inf
        self._missed = False
        self._has_initial_burst = False
        self._butterflies.clear()
        self._sparkles.clear()

    def clear_gesture(self) -> None:
        """Gracefully end active hand emission while allowing existing butterflies to fade into sparkles."""
        self._held_since = None
        self._missed = False
        self._has_initial_burst = False
        if self.state == "active":
            self.state = "fading"

    def toggle(self) -> None:
        """Toggle Butterfly Magic ON/OFF (bound to keyboard shortcut 'B')."""
        self.enabled = not self.enabled
        self.clear()

    def _higher_priority_active(
        self,
        hands: Sequence[HandDetection],
        aspect_ratio: float,
        suppressed: bool,
    ) -> bool:
        if suppressed or len(hands) >= 2:
            return True
        if detect_heart_gestures(hands, aspect_ratio):
            return True
        if detect_l_gesture(hands, aspect_ratio, allow_partial=False) is not None:
            return True
        box_pose = detect_energy_box_pose(hands, aspect_ratio)
        if box_pose is not None and (box_pose.is_valid_open_pose or box_pose.is_valid_seed_pose):
            return True
        return False

    def render(
        self,
        frame: np.ndarray,
        hands: Sequence[HandDetection],
        now: float,
        suppressed: bool = False,
    ) -> None:
        """Update open-hand gesture state, advance butterfly swarm, and render onto `frame`."""
        if not self.enabled:
            return

        h_img, w_img = frame.shape[:2]
        aspect_ratio = float(w_img) / float(max(h_img, 1))

        if self._higher_priority_active(hands, aspect_ratio, suppressed):
            candidate = None
            force_fade = True
        else:
            candidate = detect_butterfly_hand(hands, aspect_ratio)
            force_fade = False

        self._update_gesture_state(candidate, aspect_ratio, now, force_fade=force_fade)
        self._step_and_prune_particles(aspect_ratio, now)

        if self.state == "idle" and not self._butterflies and not self._sparkles:
            return

        self._draw_all(frame, now)

    def _update_gesture_state(
        self,
        candidate: Optional[OpenHandCandidate],
        aspect_ratio: float,
        now: float,
        force_fade: bool = False,
    ) -> None:
        dt = _clamp(now - self._last_step_time, 1e-3, 0.1) if self._last_step_time > 0 else 0.016
        self._last_step_time = now

        if force_fade:
            self._held_since = None
            self._missed = False
            self._has_initial_burst = False
            if self.state == "active":
                self.state = "fading"
                self._fade_started = now
                # Accelerate remaining lifetimes so butterflies dissolve promptly into sparkles
                for b in self._butterflies:
                    b.lifetime = min(b.lifetime, max(0.05, (now - b.born) + FADE_OUT_DURATION))
            return

        elapsed = now - self._last_seen
        if candidate is None:
            self._hand_vel = (self._hand_vel[0] * 0.7, self._hand_vel[1] * 0.7)
            if elapsed > MISSED_GESTURE_GRACE:
                self._held_since = None
                self._missed = False
                self._has_initial_burst = False
                if self.state == "active":
                    self.state = "fading"
                    self._fade_started = now
                    for b in self._butterflies:
                        b.lifetime = min(b.lifetime, max(0.05, (now - b.born) + FADE_OUT_DURATION))
            else:
                self._missed = True
            return

        # Smooth anchor and estimate hand velocity for swarm following
        max_gap = MISSED_GESTURE_GRACE if self._missed else MAX_FRAME_GAP
        if self._held_since is None or elapsed > max_gap:
            self._held_since = now
            self._has_initial_burst = False
            self._anchor = candidate.spawn_origin
            self._prev_anchor = self._anchor
            self._hand_vel = (0.0, 0.0)
            self._hand_scale = candidate.hand_scale
        else:
            if self._missed:
                self._held_since += elapsed
            self._prev_anchor = self._anchor
            alpha = 0.36
            nx = self._anchor[0] + alpha * (candidate.spawn_origin[0] - self._anchor[0])
            ny = self._anchor[1] + alpha * (candidate.spawn_origin[1] - self._anchor[1])
            self._anchor = (nx, ny)
            raw_vx = (self._anchor[0] - self._prev_anchor[0]) / dt
            raw_vy = (self._anchor[1] - self._prev_anchor[1]) / dt
            self._hand_vel = (
                0.5 * self._hand_vel[0] + 0.5 * _clamp(raw_vx, -1.8, 1.8),
                0.5 * self._hand_vel[1] + 0.5 * _clamp(raw_vy, -1.8, 1.8),
            )
            self._hand_scale += 0.35 * (candidate.hand_scale - self._hand_scale)

        self._missed = False
        self._last_seen = now

        if now - self._held_since < HOLD_SECONDS:
            return

        self.state = "active"
        if not self._has_initial_burst:
            # Start with a small burst of 3-5 butterflies
            burst_count = self._rng.randint(3, 5)
            self._spawn_butterflies(burst_count, aspect_ratio, now, is_burst=True)
            self._has_initial_burst = True
            self._last_emission = now
        elif now - self._last_emission >= EMISSION_COOLDOWN:
            # Emit 1-2 butterflies gradually while hand remains active
            stream_count = self._rng.randint(1, 2)
            self._spawn_butterflies(stream_count, aspect_ratio, now, is_burst=False)
            self._last_emission = now

    def _spawn_butterflies(
        self,
        count: int,
        aspect_ratio: float,
        now: float,
        is_burst: bool = False,
    ) -> None:
        rng = self._rng
        available = MAX_BUTTERFLIES - len(self._butterflies)
        to_spawn = min(count, available)
        if to_spawn <= 0:
            return

        ax, ay = self._anchor
        spread = min(0.025, 0.16 * self._hand_scale)

        for idx in range(to_spawn):
            if to_spawn > 1:
                fan_frac = (idx / (to_spawn - 1)) * 2.0 - 1.0
                angle = fan_frac * math.radians(65.0) + rng.uniform(-0.22, 0.22)
            else:
                angle = rng.uniform(-math.radians(55.0), math.radians(55.0))

            out_speed = rng.uniform(0.10, 0.24) if is_burst else rng.uniform(0.07, 0.18)
            lift = rng.uniform(0.11, 0.23)
            b_size = _clamp(self._hand_scale * rng.uniform(0.14, 0.25), 0.022, 0.044)
            pal_idx = (idx + rng.randint(0, len(BUTTERFLY_PALETTES) - 1)) % len(BUTTERFLY_PALETTES)

            bx = ax + rng.uniform(-spread, spread) / max(aspect_ratio, 1.0)
            by = ay + rng.uniform(-spread, spread)

            self._butterflies.append(
                ButterflyParticle(
                    x=bx,
                    y=by,
                    vx=math.sin(angle) * out_speed / max(aspect_ratio, 1.0),
                    vy=-lift * 0.6,
                    born=now,
                    lifetime=rng.uniform(1.45, 2.25),
                    size=b_size,
                    flap_freq=rng.uniform(2.6, 4.2),
                    flap_phase=rng.uniform(0.0, 2.0 * math.pi),
                    orbit_angle=rng.uniform(0.0, 2.0 * math.pi),
                    orbit_speed=rng.uniform(2.4, 3.8) * (1.0 if idx % 2 == 0 else -1.0),
                    outward_vx=math.sin(angle) * out_speed,
                    lift_vy=lift,
                    hover_phase=rng.uniform(0.0, 2.0 * math.pi),
                    palette_idx=pal_idx,
                    heading_rad=angle * 0.6,
                    last_update=now,
                )
            )

            # Spawn a tiny birth sparkle at emergence point
            if len(self._sparkles) < MAX_SPARKLES:
                _, rim_col = BUTTERFLY_PALETTES[pal_idx]
                self._sparkles.append(
                    SparkleParticle(
                        x=bx,
                        y=by,
                        vx=rng.uniform(-0.04, 0.04),
                        vy=rng.uniform(-0.08, -0.02),
                        born=now,
                        lifetime=rng.uniform(0.32, 0.52),
                        size=b_size * 0.42,
                        phase=rng.uniform(0.0, 2.0 * math.pi),
                        color=rim_col,
                    )
                )

    def _step_and_prune_particles(self, aspect_ratio: float, now: float) -> None:
        rng = self._rng
        hand_active = self.state == "active" and (now - self._last_seen <= MISSED_GESTURE_GRACE)
        kept_butterflies: list[ButterflyParticle] = []

        for b in self._butterflies:
            age = now - b.born
            if age >= b.lifetime:
                continue

            b.step(
                now=now,
                hand_anchor=self._anchor,
                hand_vel=self._hand_vel,
                hand_active=hand_active,
                aspect_ratio=aspect_ratio,
            )

            # When a butterfly enters the final 22% of its life (or is fading out), dissolve into sparkles
            progress = age / b.lifetime
            if progress >= 0.78 and not b.dissolved:
                b.dissolved = True
                _, rim_col = BUTTERFLY_PALETTES[b.palette_idx]
                for _ in range(min(3, MAX_SPARKLES - len(self._sparkles))):
                    self._sparkles.append(
                        SparkleParticle(
                            x=b.x + rng.uniform(-0.012, 0.012),
                            y=b.y + rng.uniform(-0.012, 0.012),
                            vx=b.vx * 0.4 + rng.uniform(-0.05, 0.05),
                            vy=b.vy * 0.4 + rng.uniform(-0.09, -0.02),
                            born=now,
                            lifetime=rng.uniform(0.35, 0.60),
                            size=b.size * rng.uniform(0.35, 0.55),
                            phase=rng.uniform(0.0, 2.0 * math.pi),
                            color=rim_col,
                        )
                    )

            kept_butterflies.append(b)

        self._butterflies = kept_butterflies
        self._sparkles = [s for s in self._sparkles if now - s.born < s.lifetime]

        if self.state == "fading" and not self._butterflies and not self._sparkles:
            self.state = "idle"

    def _draw_all(self, frame: np.ndarray, now: float) -> None:
        h_img, w_img = frame.shape[:2]
        sparkle_tex = _get_magic_sparkle_sprite()

        # 1. Draw soft glowing energy spawn point near the palm while active
        if self.state == "active" and (now - self._last_seen <= MISSED_GESTURE_GRACE):
            pulse = 0.82 + 0.18 * math.sin(now * 8.0)
            px = self._anchor[0] * w_img
            py = self._anchor[1] * h_img
            seed_r = max(10.0, self._hand_scale * h_img * 0.16 * pulse)
            self._composite_sparkle(frame, sparkle_tex, px, py, radius=seed_r, opacity=0.72 * pulse)

        # 2. Draw dissolving & trailing fairy-dust sparkles
        for s in self._sparkles:
            age = max(0.0, now - s.born)
            p = _clamp(age / s.lifetime, 0.0, 1.0)
            sx = (s.x + s.vx * age) * w_img
            sy = (s.y + s.vy * age) * h_img
            twinkle = 0.35 + 0.65 * (math.sin(s.phase + age * 14.0) ** 2)
            sr = max(2.5, s.size * h_img * (1.0 - 0.35 * p))
            self._composite_sparkle(
                frame,
                sparkle_tex,
                sx,
                sy,
                radius=sr,
                opacity=(1.0 - p) ** 1.3 * twinkle * 0.88,
            )

        # 3. Draw glowing butterflies with light particle trails and 3D wing flapping
        for b in self._butterflies:
            age = max(0.0, now - b.born)
            progress = _clamp(age / b.lifetime, 0.0, 1.0)

            fade_in = _ease_out_cubic(min(age / 0.18, 1.0))
            fade_out = (1.0 - progress) ** 1.35
            opacity = 0.94 * fade_in * fade_out
            if opacity <= 0.01:
                continue

            bx = b.x * w_img
            by = b.y * h_img
            radius = max(6.0, b.size * h_img * (0.45 + 0.55 * fade_in) * (1.0 - 0.22 * progress))

            # Draw light particle trail behind the wings
            for t_idx, (tx_n, ty_n) in enumerate(b.trail):
                t_frac = (t_idx + 1) / (len(b.trail) + 1)
                tr = max(2.0, radius * 0.22 * t_frac)
                self._composite_sparkle(
                    frame,
                    sparkle_tex,
                    tx_n * w_img,
                    ty_n * h_img,
                    radius=tr,
                    opacity=opacity * 0.45 * t_frac,
                )

            # Compute 3D wing-flapping foreshortening along local wingspan axis (u-axis)
            flap_wave = 0.5 * (1.0 + math.cos(2.0 * math.pi * b.flap_freq * age + b.flap_phase))
            wing_span_scale = 0.26 + 0.74 * (flap_wave ** 0.78)
            # Subtle shimmer boost when wings fold upward catching the light
            shimmer_opacity = _clamp(opacity * (1.08 - 0.12 * wing_span_scale), 0.0, 0.98)

            self._composite_flapping_butterfly(
                frame=frame,
                sprite=_get_butterfly_sprite(b.palette_idx),
                cx=bx,
                cy=by,
                radius=radius,
                wing_span_scale=wing_span_scale,
                heading_rad=b.heading_rad,
                opacity=shimmer_opacity,
            )

    @staticmethod
    def _composite_flapping_butterfly(
        frame: np.ndarray,
        sprite: np.ndarray,
        cx: float,
        cy: float,
        radius: float,
        wing_span_scale: float,
        heading_rad: float,
        opacity: float,
    ) -> None:
        """
        Composite a pre-rendered premultiplied float32 BGRA butterfly sprite with anisotropic
        3D wing-flapping scale (`wing_span_scale` along local X, `1.0` along local Y) rotated by `heading_rad`.
        """
        if opacity <= 0.008 or radius < 2.5:
            return

        h_img, w_img = frame.shape[:2]
        pad = radius * 1.25 + 2.0
        x0 = max(0, int(math.floor(cx - pad)))
        x1 = min(w_img, int(math.ceil(cx + pad)))
        y0 = max(0, int(math.floor(cy - pad)))
        y1 = min(h_img, int(math.ceil(cy + pad)))
        if x1 <= x0 or y1 <= y0:
            return

        roi_w = x1 - x0
        roi_h = y1 - y0
        src_h, src_w = sprite.shape[:2]
        src_cx = (src_w - 1) * 0.5
        src_cy = (src_h - 1) * 0.5

        base_scale = max((2.0 * radius) / src_w, 1e-4)
        su = base_scale * max(wing_span_scale, 0.18)
        sv = base_scale

        ca = math.cos(heading_rad)
        sa = math.sin(heading_rad)

        # Forward affine matrix M = R(heading) @ diag(su, sv) mapping sprite center to ROI center
        m00 = ca * su
        m01 = -sa * sv
        m10 = sa * su
        m11 = ca * sv
        dst_cx = cx - x0
        dst_cy = cy - y0

        mat = np.array(
            [
                [m00, m01, dst_cx - (m00 * src_cx + m01 * src_cy)],
                [m10, m11, dst_cy - (m10 * src_cx + m11 * src_cy)],
            ],
            dtype=np.float32,
        )

        warped = cv2.warpAffine(
            sprite,
            mat,
            (roi_w, roi_h),
            flags=cv2.INTER_LINEAR,
            borderMode=cv2.BORDER_CONSTANT,
            borderValue=(0.0, 0.0, 0.0, 0.0),
        )

        alpha = warped[..., 3:4] * float(opacity)
        premult_bgr = warped[..., :3] * float(opacity)

        target = frame[y0:y1, x0:x1]
        blended = target.astype(np.float32) * (1.0 - alpha * 0.72) + premult_bgr
        np.clip(blended, 0.0, 255.0, out=blended)
        target[:] = blended.astype(np.uint8)

    @staticmethod
    def _composite_sparkle(
        frame: np.ndarray,
        sprite: np.ndarray,
        cx: float,
        cy: float,
        radius: float,
        opacity: float,
    ) -> None:
        if opacity <= 0.01 or radius < 1.2:
            return
        h_img, w_img = frame.shape[:2]
        x0 = max(0, int(math.floor(cx - radius)))
        x1 = min(w_img, int(math.ceil(cx + radius)))
        y0 = max(0, int(math.floor(cy - radius)))
        y1 = min(h_img, int(math.ceil(cy + radius)))
        if x1 <= x0 or y1 <= y0:
            return

        src_h, src_w = sprite.shape[:2]
        scale = (2.0 * radius) / src_w
        if scale <= 1e-4:
            return

        mat = np.array(
            [
                [scale, 0.0, (cx - x0) - scale * (src_w - 1) * 0.5],
                [0.0, scale, (cy - y0) - scale * (src_h - 1) * 0.5],
            ],
            dtype=np.float32,
        )
        warped = cv2.warpAffine(
            sprite,
            mat,
            (x1 - x0, y1 - y0),
            flags=cv2.INTER_LINEAR,
            borderMode=cv2.BORDER_CONSTANT,
            borderValue=(0.0, 0.0, 0.0, 0.0),
        )
        target = frame[y0:y1, x0:x1]
        blended = target.astype(np.float32) + warped[..., :3] * float(opacity)
        np.clip(blended, 0.0, 255.0, out=blended)
        target[:] = blended.astype(np.uint8)
