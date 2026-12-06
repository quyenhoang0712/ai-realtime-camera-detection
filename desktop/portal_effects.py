"""
Dynamic Stretching Right-Triangle L-Gesture Energy String & Blur Membrane.

State Machine:
  idle -> spark_seed -> stretching -> active_triangle -> retracting -> fade_out -> idle

Features:
- Continuous finger-opening/closing tracking:
    * Detects both the initial closed/parting thumb+index L-seed and the open L-gesture
      (while middle, ring, and pinky fingers remain folded).
    * Computes a continuous `openness` progression in [0.0, 1.0] from thumb-index tip separation,
      inter-finger angle, and index extension.
- Dynamic Right-Triangle Geometry attached directly to the fingers:
    * Right-angle vertex V0 anchors at the inner L-corner webbing between thumb and index bases.
    * Index leg stretches along the index finger out to the index tip (landmark 8).
    * Perpendicular thumb leg stretches along the thumb direction out to the thumb tip (landmark 4).
    * Hypotenuse progressively bridges across from both fingertips as the L opens, locking
      into a complete right-triangle energy construct.
- Soft Blur / Hazy Energy-Field Interior:
    * Blurs the live camera feed inside the stretched right triangle with a lightweight
      downsample-Gaussian-upscale pipeline and translucent holographic shimmer wave.
- Electric Energy-String Border:
    * Thin glowing electric-cyan, neon-blue, violet, and soft-white filaments with traveling
      energy pulses, subtle electric flicker, brighter corner nodes, and edge sparks.
"""

from __future__ import annotations

import math
import random
from dataclasses import dataclass
from functools import lru_cache
from typing import Literal, Optional, Sequence, Tuple

import cv2
import numpy as np

from energy_box_effects import detect_energy_box_pose
from hand_tracking import FINGER_JOINTS, HandDetection, calculate_angle_deg, distance_2d, has_finite_landmarks
from heart_effects import detect_heart_gestures


PortalState = Literal[
    "idle",
    "spark_seed",
    "stretching",
    "active_triangle",
    "retracting",
    "fade_out",
]
Point = Tuple[float, float]

# Timing & threshold constants
HOLD_SECONDS = 0.04             # Minimal debounce before spawning spark_seed / stretching
MISSED_GESTURE_GRACE = 0.16
MAX_FRAME_GAP = 0.35
SPAWN_DURATION = 0.24           # Smooth catch-up ramp when a hand enters already in full L-pose
FADE_OUT_DURATION = 0.22
COLLAPSE_DURATION = FADE_OUT_DURATION  # Alias kept for backward compatibility

# Continuous openness thresholds
SEED_MIN_OPENNESS = 0.04
STRETCH_START_OPENNESS = 0.30
HYPOTENUSE_START_OPENNESS = 0.40
ACTIVE_TRIANGLE_OPENNESS = 0.74
RETRACT_TRIGGER_OPENNESS = 0.68
SEED_COLLAPSE_OPENNESS = 0.26

MAX_EDGE_SPARKS = 6

# Sci-fi electric palette (BGR)
ELECTRIC_CYAN = (255, 240, 75)
NEON_BLUE = (255, 155, 40)
VIOLET_ACCENT = (245, 95, 195)
SOFT_WHITE = (255, 253, 245)


def _clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, val))


def _ease_out_cubic(t: float) -> float:
    c = _clamp(t, 0.0, 1.0)
    inv = 1.0 - c
    return 1.0 - inv * inv * inv


@lru_cache(maxsize=1)
def _get_portal_spark_sprite(size: int = 36) -> np.ndarray:
    """Pre-render a 36x36 premultiplied float32 BGRA glowing electric spark/node sprite."""
    coords = np.linspace(-1.0, 1.0, size, dtype=np.float32)
    u, v = np.meshgrid(coords, coords)
    r = np.hypot(u, v)

    core = np.exp(-((r / 0.20) ** 2))
    rays = 0.55 * (
        np.exp(-(np.abs(u) / 0.045 + np.abs(v) / 0.44))
        + np.exp(-(np.abs(v) / 0.045 + np.abs(u) / 0.44))
    )
    t_edge = np.clip((r - 0.52) / 0.48, 0.0, 1.0)
    fade = 1.0 - t_edge * t_edge * (3.0 - 2.0 * t_edge)
    halo = 0.36 * np.exp(-((r / 0.50) ** 2)) * fade
    alpha = np.clip((core + rays + halo) * fade, 0.0, 1.0)

    c_white = np.array(SOFT_WHITE, dtype=np.float32)
    c_cyan = np.array(ELECTRIC_CYAN, dtype=np.float32)
    mix = np.clip(core + 0.38 * rays, 0.0, 1.0)[..., None]
    bgr = c_cyan * (1.0 - mix) + c_white * mix

    tex = np.empty((size, size, 4), dtype=np.float32)
    tex[..., :3] = bgr * alpha[..., None]
    tex[..., 3] = alpha
    return tex


_get_portal_spark_sprite()


@dataclass(frozen=True)
class LGestureCandidate:
    """
    Detected one-hand L-gesture or opening/closing L-seed with right-triangle vertices
    and continuous `openness` factor in [0.0, 1.0].
    """
    anchor: Point          # Centroid of the right triangle in normalized [0, 1] coords
    corner_vertex: Point   # Right-angle vertex V0 at the L-corner in normalized [0, 1] coords
    index_vertex: Point    # Full-extent index-leg vertex V_idx near index tip
    thumb_vertex: Point    # Full-extent thumb-leg vertex V_th near thumb tip
    hand_scale: float      # Projected palm size in frame-height units
    angle_deg: float       # Angle between thumb and index finger
    openness: float        # Continuous opening progression in [0.0, 1.0]
    is_full_l: bool        # True when thumb and index form a full ~90-deg L gesture
    hand_label: str


def detect_l_gesture(
    hands: Sequence[HandDetection],
    aspect_ratio: float,
    allow_partial: bool = False,
) -> Optional[LGestureCandidate]:
    """
    Recognize the one-hand 'L' gesture (and, when `allow_partial=True`, the continuous
    opening/closing transition between thumb+index close together and full L shape)
    from 21 MediaPipe hand landmarks:
    - Middle, ring, and pinky fingers MUST be folded into the palm.
    - Index finger points upward (not folded into a fist).
    - Computes continuous `openness` in [0.0, 1.0] from thumb-index separation and angle.
    - Constructs a right triangle anchored at the inner L-corner V0 and reaching out to
      the index fingertip and thumb tip.
    """
    if not hands:
        return None

    if detect_heart_gestures(hands, aspect_ratio):
        return None

    best_candidate: Optional[LGestureCandidate] = None
    best_score = -math.inf

    for hand in hands:
        lms = hand.landmarks
        if not has_finite_landmarks(lms):
            continue
        if not all(-0.06 <= lms[i].x <= 1.06 and -0.06 <= lms[i].y <= 1.06 for i in (0, 2, 4, 5, 8, 9, 17)):
            continue

        pts = [(p.x * aspect_ratio, p.y) for p in lms]
        wrist = pts[0]
        palm_len = distance_2d(wrist, pts[9])
        palm_wid = distance_2d(pts[5], pts[17])
        palm = max(palm_len, palm_wid)
        if palm < 0.035 or palm_len < 0.020:
            continue

        # 1. Middle, ring, and pinky fingers MUST all be folded (rejects open palm, peace sign, etc.)
        folded_ok = True
        for fname in ("middle", "ring", "pinky"):
            mcp_i, pip_i, dip_i, tip_i = FINGER_JOINTS[fname]
            pip_ang = calculate_angle_deg(pts[mcp_i], pts[pip_i], pts[dip_i])
            tip_reach = distance_2d(wrist, pts[tip_i]) - distance_2d(wrist, pts[pip_i])
            if pip_ang >= 145.0 and tip_reach > 0.06 * palm:
                folded_ok = False
                break
            if tip_reach > 0.14 * palm:
                folded_ok = False
                break
        if not folded_ok:
            continue

        # 2. Index finger geometry
        idx_mcp, idx_pip, idx_dip, idx_tip = pts[5], pts[6], pts[7], pts[8]
        idx_pip_angle = calculate_angle_deg(idx_mcp, idx_pip, idx_dip)
        idx_dip_angle = calculate_angle_deg(idx_pip, idx_dip, idx_tip)
        idx_vec = (idx_tip[0] - idx_mcp[0], idx_tip[1] - idx_mcp[1])
        idx_len = math.hypot(*idx_vec)
        idx_reach = distance_2d(wrist, idx_tip) - distance_2d(wrist, idx_pip)

        # Reject closed fist (where index finger is also folded down into palm)
        if idx_len < 0.30 * palm or idx_reach < 0.02 * palm or idx_pip_angle < 115.0:
            continue

        upward_cos = -idx_vec[1] / max(idx_len, 1e-6)
        if upward_cos < 0.58:
            continue

        # 3. Thumb geometry
        th_cmc, th_mcp, th_ip, th_tip = pts[1], pts[2], pts[3], pts[4]
        th_mcp_angle = calculate_angle_deg(th_cmc, th_mcp, th_ip)
        th_ip_angle = calculate_angle_deg(th_mcp, th_ip, th_tip)
        th_vec = (th_tip[0] - th_mcp[0], th_tip[1] - th_mcp[1])
        th_len = math.hypot(*th_vec)
        if th_len < 0.22 * palm:
            continue

        # Reject pure 1-finger pointing where thumb is tucked tightly across the palm toward pinky
        th_outward = distance_2d(th_tip, pts[17]) - distance_2d(th_ip, pts[17])
        tip_sep = distance_2d(th_tip, idx_tip)
        th_idx_base_dist = distance_2d(th_tip, idx_mcp)

        if th_outward <= 0.02 * palm_wid:
            continue

        # 4. Inter-finger angle between index vector and thumb vector
        cos_l = (idx_vec[0] * th_vec[0] + idx_vec[1] * th_vec[1]) / max(idx_len * th_len, 1e-6)
        cos_l = _clamp(cos_l, -1.0, 1.0)
        l_angle_deg = math.degrees(math.acos(cos_l))

        # Check strict full L-gesture criteria
        is_full_l = (
            idx_len >= 0.45 * palm
            and idx_pip_angle >= 138.0
            and idx_dip_angle >= 125.0
            and idx_reach >= 0.14 * palm
            and upward_cos >= 0.66
            and th_len >= 0.34 * palm
            and th_mcp_angle >= 132.0
            and th_ip_angle >= 122.0
            and th_outward > 0.05 * palm_wid
            and th_idx_base_dist >= 0.44 * palm
            and tip_sep >= 0.62 * palm
            and 58.0 <= l_angle_deg <= 122.0
        )

        # Compute continuous opening progression in [0.0, 1.0] without artificial jump
        u_sep = _clamp((tip_sep / palm - 0.45) / 0.50, 0.0, 1.0)
        u_ang = _clamp((l_angle_deg - 24.0) / 58.0, 0.0, 1.0)
        u_base = _clamp((th_idx_base_dist / palm - 0.25) / 0.42, 0.0, 1.0)
        openness = _clamp(0.35 * u_sep + 0.45 * u_ang + 0.20 * u_base, 0.05, 1.0)

        if not is_full_l:
            if not allow_partial:
                continue
            # For partial opening/closing L-seed, require thumb not tucked into palm and index upright
            if openness < SEED_MIN_OPENNESS or th_idx_base_dist < 0.22 * palm or l_angle_deg > 130.0:
                continue

        # 5. Construct Right-Triangle Geometry directly attached to the L-corner and fingertips:
        u_idx = (idx_vec[0] / idx_len, idx_vec[1] / idx_len)
        perp = (-u_idx[1], u_idx[0])
        if perp[0] * th_vec[0] + perp[1] * th_vec[1] < 0.0:
            perp = (-perp[0], -perp[1])
        u_th_raw = (th_vec[0] / th_len, th_vec[1] / th_len)
        # Blend 84% exact 90-deg perpendicular with 16% raw thumb angle so the shape is a true
        # right triangle (~90 deg at V0) whose two legs align with the index finger and thumb
        bx = 0.84 * perp[0] + 0.16 * u_th_raw[0]
        by = 0.84 * perp[1] + 0.16 * u_th_raw[1]
        b_norm = max(math.hypot(bx, by), 1e-6)
        u_th = (bx / b_norm, by / b_norm)

        # Right-angle vertex V0 anchored right at the inner L-corner webbing between Index MCP (5) and Thumb MCP (2)
        web_x = 0.58 * idx_mcp[0] + 0.42 * th_mcp[0]
        web_y = 0.58 * idx_mcp[1] + 0.42 * th_mcp[1]
        inward_nudge = 0.045 * palm
        v0_x = web_x + inward_nudge * (u_idx[0] + u_th[0])
        v0_y = web_y + inward_nudge * (u_idx[1] + u_th[1])

        # Full-extent leg lengths reach directly out to the index tip (8) and thumb tip (4)
        dist_v0_to_idx_tip = distance_2d((v0_x, v0_y), idx_tip)
        dist_v0_to_th_tip = distance_2d((v0_x, v0_y), th_tip)
        leg_idx = _clamp(0.95 * dist_v0_to_idx_tip, 0.48 * palm, 1.18 * palm)
        leg_th = _clamp(0.95 * dist_v0_to_th_tip, 0.44 * palm, 1.12 * palm)

        v_idx_x = v0_x + leg_idx * u_idx[0]
        v_idx_y = v0_y + leg_idx * u_idx[1]
        v_th_x = v0_x + leg_th * u_th[0]
        v_th_y = v0_y + leg_th * u_th[1]

        inv_aspect = 1.0 / max(aspect_ratio, 1e-6)
        v0_norm = (_clamp(v0_x * inv_aspect, 0.01, 0.99), _clamp(v0_y, 0.01, 0.99))
        v_idx_norm = (_clamp(v_idx_x * inv_aspect, 0.01, 0.99), _clamp(v_idx_y, 0.01, 0.99))
        v_th_norm = (_clamp(v_th_x * inv_aspect, 0.01, 0.99), _clamp(v_th_y, 0.01, 0.99))
        centroid = (
            (v0_norm[0] + v_idx_norm[0] + v_th_norm[0]) / 3.0,
            (v0_norm[1] + v_idx_norm[1] + v_th_norm[1]) / 3.0,
        )

        score = openness - 0.005 * abs(l_angle_deg - 90.0)
        if score > best_score:
            best_score = score
            best_candidate = LGestureCandidate(
                anchor=centroid,
                corner_vertex=v0_norm,
                index_vertex=v_idx_norm,
                thumb_vertex=v_th_norm,
                hand_scale=palm,
                angle_deg=l_angle_deg,
                openness=openness,
                is_full_l=is_full_l,
                hand_label=hand.label,
            )

    return best_candidate


def sample_right_triangle_perimeter(
    v0: Tuple[float, float],
    v_idx: Tuple[float, float],
    v_th: Tuple[float, float],
    points_per_edge: int = 30,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """
    Sample evenly spaced points along the 3 edges of the right triangle
    (Edge 0: V0 -> V_idx, Edge 1: V_idx -> V_th, Edge 2: V_th -> V0),
    with outward unit normals and an edge-interior wave envelope that pins vertices cleanly.
    """
    verts = np.array([v0, v_idx, v_th], dtype=np.float32)
    n_total = points_per_edge * 3
    pts = np.empty((n_total, 2), dtype=np.float32)
    wave_env = np.empty(n_total, dtype=np.float32)

    t_lin = np.linspace(0.0, 1.0, points_per_edge, endpoint=False, dtype=np.float32)
    edge_env = np.sin(np.pi * t_lin) ** 0.80

    for edge_i in range(3):
        p_start = verts[edge_i]
        p_end = verts[(edge_i + 1) % 3]
        sl = slice(edge_i * points_per_edge, (edge_i + 1) * points_per_edge)
        pts[sl] = p_start[None, :] * (1.0 - t_lin[:, None]) + p_end[None, :] * t_lin[:, None]
        wave_env[sl] = edge_env

    tangents = np.roll(pts, -1, axis=0) - np.roll(pts, 1, axis=0)
    t_len = np.maximum(np.hypot(tangents[:, 0], tangents[:, 1]), 1e-6)
    tx = tangents[:, 0] / t_len
    ty = tangents[:, 1] / t_len

    centroid = verts.mean(axis=0)
    nx = -ty
    ny = tx
    to_out = pts - centroid[None, :]
    if float(np.sum(nx * to_out[:, 0] + ny * to_out[:, 1])) < 0.0:
        nx = -nx
        ny = -ny

    normals = np.column_stack((nx, ny)).astype(np.float32)
    return pts, normals, wave_env


def _apply_triangle_interior_blur(
    frame: np.ndarray,
    poly_pts: np.ndarray,
    opacity: float,
    now: float,
) -> None:
    """
    Apply a soft, hazy, slightly translucent energy-field blur strictly inside the
    stretched right triangle while keeping the outside camera feed sharp.
    """
    if opacity <= 0.02 or len(poly_pts) < 3:
        return

    h_img, w_img = frame.shape[:2]
    pad = 8
    x0 = max(0, int(math.floor(float(poly_pts[:, 0].min()) - pad)))
    x1 = min(w_img, int(math.ceil(float(poly_pts[:, 0].max()) + pad)))
    y0 = max(0, int(math.floor(float(poly_pts[:, 1].min()) - pad)))
    y1 = min(h_img, int(math.ceil(float(poly_pts[:, 1].max()) + pad)))
    roi_w = x1 - x0
    roi_h = y1 - y0
    if roi_w < 8 or roi_h < 8:
        return

    roi = frame[y0:y1, x0:x1]

    # Lightweight downsample -> GaussianBlur -> upscale
    down_w = max(4, roi_w // 2)
    down_h = max(4, roi_h // 2)
    small = cv2.resize(roi, (down_w, down_h), interpolation=cv2.INTER_AREA)
    blurred_small = cv2.GaussianBlur(small, (11, 11), 3.2)
    blurred = cv2.resize(blurred_small, (roi_w, roi_h), interpolation=cv2.INTER_LINEAR).astype(np.float32)

    raw_mask = np.zeros((roi_h, roi_w), dtype=np.float32)
    local_poly = np.rint(poly_pts - np.array([[x0, y0]], dtype=np.float32)).astype(np.int32)
    cv2.fillPoly(raw_mask, [local_poly], 1.0, lineType=cv2.LINE_AA)
    soft_mask = cv2.GaussianBlur(raw_mask, (9, 9), 2.4)

    # Translucent energy membrane blend (max 0.65 opacity so center is never opaque)
    alpha_mask = (soft_mask * (0.65 * float(opacity)))[..., None]

    ys, xs = np.indices((roi_h, roi_w), dtype=np.float32)
    wave = 0.5 + 0.5 * np.sin((xs + x0) * 0.07 - (ys + y0) * 0.06 - now * 4.5)
    shimmer = (wave * soft_mask * 0.16)[..., None]

    haze_tint = np.array((242.0, 205.0, 150.0), dtype=np.float32)
    cyan_tint = np.array(ELECTRIC_CYAN, dtype=np.float32)
    dreamy_interior = blurred * 0.86 + haze_tint * 0.14
    dreamy_interior = dreamy_interior * (1.0 - shimmer) + cyan_tint * shimmer

    orig_f = roi.astype(np.float32)
    composited = orig_f * (1.0 - alpha_mask) + dreamy_interior * alpha_mask
    np.clip(composited, 0.0, 255.0, out=composited)
    roi[:] = composited.astype(np.uint8)


class LPortalEffect:
    """
    Dynamic Stretching Right-Triangle Energy String & Blur Membrane driven continuously
    by the user's thumb and index finger motion.

    6-State Machine:
      1. idle
      2. spark_seed
      3. stretching
      4. active_triangle
      5. retracting
      6. fade_out
    """

    def __init__(self, rng: Optional[random.Random] = None) -> None:
        self.enabled: bool = True
        self._rng: random.Random = rng if rng is not None else random.Random()
        self.state: PortalState = "idle"
        self._state_since: float = 0.0
        self._held_since: Optional[float] = None
        self._last_seen: float = -math.inf
        self._missed: bool = False

        # Continuous smoothed stretch/growth factor in [0.0, 1.0] and peak memory
        self._growth: float = 0.0
        self._peak_growth: float = 0.0
        self._fade_start_growth: float = 0.25

        # Smoothed normalized vertices & centroid of the full right triangle
        self._cx: float = 0.5
        self._cy: float = 0.5
        self._v0: Point = (0.5, 0.55)
        self._v_idx: Point = (0.5, 0.40)
        self._v_th: Point = (0.36, 0.55)
        self._hand_scale: float = 0.16

        self._edge_sparks: list[Tuple[float, float, float]] = [
            (i / MAX_EDGE_SPARKS, 0.26 + 0.09 * (i % 3), i * 1.2)
            for i in range(MAX_EDGE_SPARKS)
        ]

    def clear(self) -> None:
        """Immediately reset state machine without animation."""
        self.state = "idle"
        self._held_since = None
        self._last_seen = -math.inf
        self._missed = False
        self._growth = 0.0
        self._peak_growth = 0.0

    def toggle(self) -> None:
        """Toggle the L-Gesture Right-Triangle Energy String ON/OFF (shortcut 'P')."""
        self.enabled = not self.enabled
        self.clear()

    def _higher_priority_active(
        self,
        hands: Sequence[HandDetection],
        aspect_ratio: float,
        suppressed: bool,
    ) -> bool:
        if suppressed:
            return True
        if detect_heart_gestures(hands, aspect_ratio):
            return True
        box_pose = detect_energy_box_pose(hands, aspect_ratio)
        if box_pose is not None and box_pose.is_valid_open_pose:
            return True
        return False

    def render(
        self,
        frame: np.ndarray,
        hands: Sequence[HandDetection],
        now: float,
        suppressed: bool = False,
    ) -> None:
        """Advance the 6-state machine and render the stretching electric right triangle."""
        if not self.enabled:
            return

        h_img, w_img = frame.shape[:2]
        aspect_ratio = float(w_img) / float(max(h_img, 1))

        if self._higher_priority_active(hands, aspect_ratio, suppressed):
            candidate = None
            force_fade = True
        else:
            candidate = detect_l_gesture(hands, aspect_ratio, allow_partial=True)
            force_fade = False

        self._update_state(candidate, now, force_fade=force_fade)

        if self.state == "idle":
            return

        self._draw_effect(frame, now)

    def _smooth_geometry(self, candidate: LGestureCandidate, alpha: float = 0.38) -> None:
        a = _clamp(alpha, 0.05, 1.0)
        self._v0 = (
            self._v0[0] + a * (candidate.corner_vertex[0] - self._v0[0]),
            self._v0[1] + a * (candidate.corner_vertex[1] - self._v0[1]),
        )
        self._v_idx = (
            self._v_idx[0] + a * (candidate.index_vertex[0] - self._v_idx[0]),
            self._v_idx[1] + a * (candidate.index_vertex[1] - self._v_idx[1]),
        )
        self._v_th = (
            self._v_th[0] + a * (candidate.thumb_vertex[0] - self._v_th[0]),
            self._v_th[1] + a * (candidate.thumb_vertex[1] - self._v_th[1]),
        )
        self._hand_scale += a * (candidate.hand_scale - self._hand_scale)
        self._update_centroid()

    def _update_centroid(self) -> None:
        g = _clamp(self._growth, 0.10, 1.0)
        vx_i = self._v0[0] + g * (self._v_idx[0] - self._v0[0])
        vy_i = self._v0[1] + g * (self._v_idx[1] - self._v0[1])
        vx_t = self._v0[0] + g * (self._v_th[0] - self._v0[0])
        vy_t = self._v0[1] + g * (self._v_th[1] - self._v0[1])
        self._cx = (self._v0[0] + vx_i + vx_t) / 3.0
        self._cy = (self._v0[1] + vy_i + vy_t) / 3.0

    def _transition_to(self, new_state: PortalState, now: float) -> None:
        if new_state == "fade_out":
            self._fade_start_growth = max(self._growth, 0.15)
        self.state = new_state
        self._state_since = now

    def _update_state(
        self,
        candidate: Optional[LGestureCandidate],
        now: float,
        force_fade: bool = False,
    ) -> None:
        state_age = now - self._state_since

        if force_fade:
            self._held_since = None
            if self.state in ("spark_seed", "stretching", "active_triangle", "retracting"):
                self._transition_to("fade_out", now)
                return
            if self.state == "fade_out" and state_age >= FADE_OUT_DURATION:
                self.clear()
            return

        # 1. IDLE
        if self.state == "idle":
            elapsed = now - self._last_seen
            if candidate is None:
                if elapsed > MISSED_GESTURE_GRACE:
                    self._held_since = None
                    self._missed = False
                else:
                    self._missed = True
                return

            max_gap = MISSED_GESTURE_GRACE if self._missed else MAX_FRAME_GAP
            if self._held_since is None or elapsed > max_gap:
                self._held_since = now
                self._smooth_geometry(candidate, alpha=1.0)
            else:
                if self._missed:
                    self._held_since += elapsed
                self._smooth_geometry(candidate, alpha=0.50)

            self._missed = False
            self._last_seen = now
            if now - self._held_since >= HOLD_SECONDS:
                self._growth = min(0.18, max(0.12, candidate.openness))
                self._peak_growth = self._growth
                self._update_centroid()
                self._transition_to("spark_seed", now)
            return

        # Handle tracking dropout across active states
        if candidate is None:
            if self.state == "fade_out":
                p = _clamp(state_age / FADE_OUT_DURATION, 0.0, 1.0)
                self._growth = self._fade_start_growth * (1.0 - p)
                self._update_centroid()
                if state_age >= FADE_OUT_DURATION:
                    self.clear()
                return

            if now - self._last_seen > MISSED_GESTURE_GRACE:
                self._transition_to("fade_out", now)
            return

        # Candidate is valid: smooth geometry and update continuous stretch progression
        self._last_seen = now
        self._smooth_geometry(candidate, alpha=0.40)

        # Target growth tracks physical finger openness, capped by a smooth temporal ramp on initial entry
        ramp_cap = _clamp(0.26 + (now - self._held_since if self._held_since is not None else 0.3) / SPAWN_DURATION, 0.26, 1.0)
        target_g = min(candidate.openness, ramp_cap)
        prev_g = self._growth
        self._growth += 0.48 * (target_g - self._growth)
        self._peak_growth = max(self._peak_growth, self._growth)
        self._update_centroid()

        # 2. SPARK_SEED (Thumb and index close together -> flickering spark at L-corner)
        if self.state == "spark_seed":
            if self._growth >= STRETCH_START_OPENNESS or candidate.openness >= STRETCH_START_OPENNESS:
                self._transition_to("stretching", now)
            return

        # 3. STRETCHING (Electric legs pull outward with finger separation; hypotenuse bridges across)
        if self.state == "stretching":
            if self._growth >= ACTIVE_TRIANGLE_OPENNESS and candidate.is_full_l:
                self._growth = max(self._growth, 0.88)
                self._peak_growth = max(self._peak_growth, self._growth)
                self._update_centroid()
                self._transition_to("active_triangle", now)
            elif candidate.openness < self._peak_growth - 0.12 and self._growth < prev_g - 0.01:
                self._transition_to("retracting", now)
            elif candidate.openness < SEED_COLLAPSE_OPENNESS:
                self._transition_to("spark_seed", now)
            return

        # 4. ACTIVE_TRIANGLE (Full energized right triangle with flowing border & blurred interior)
        if self.state == "active_triangle":
            if candidate.openness < self._peak_growth - 0.08 or candidate.openness < RETRACT_TRIGGER_OPENNESS:
                self._transition_to("retracting", now)
            else:
                self._growth = max(self._growth, 0.86)
                self._update_centroid()
            return

        # 5. RETRACTING (Fingers closing -> electric edges retract back toward L-corner)
        if self.state == "retracting":
            if candidate.openness <= SEED_COLLAPSE_OPENNESS or self._growth <= SEED_COLLAPSE_OPENNESS:
                self._transition_to("fade_out", now)
            elif candidate.openness >= ACTIVE_TRIANGLE_OPENNESS and candidate.is_full_l:
                self._transition_to("active_triangle", now)
            elif self._growth > prev_g + 0.03 and candidate.openness > STRETCH_START_OPENNESS + 0.08:
                self._peak_growth = self._growth
                self._transition_to("stretching", now)
            return

        # 6. FADE_OUT (Recovery if user immediately re-opens fingers before fade finishes)
        if self.state == "fade_out":
            if candidate.openness >= STRETCH_START_OPENNESS:
                self._peak_growth = self._growth
                self._transition_to("stretching", now)
                return
            p = _clamp(state_age / FADE_OUT_DURATION, 0.0, 1.0)
            self._growth = self._fade_start_growth * (1.0 - p)
            self._update_centroid()
            if state_age >= FADE_OUT_DURATION:
                self.clear()

    def get_current_triangle_pixels(self, width: int, height: int) -> Tuple[Point, Point, Point]:
        """
        Return the current stretched right-triangle vertices (V0, V_idx, V_th) in pixel coordinates.
        Leg lengths scale continuously with `self._growth` from the L-corner V0 out to the fingertips.
        """
        g = _clamp(self._growth, 0.05, 1.0)
        v0_px = (self._v0[0] * width, self._v0[1] * height)
        full_idx_px = (self._v_idx[0] * width, self._v_idx[1] * height)
        full_th_px = (self._v_th[0] * width, self._v_th[1] * height)

        v_idx_px = (
            v0_px[0] + g * (full_idx_px[0] - v0_px[0]),
            v0_px[1] + g * (full_idx_px[1] - v0_px[1]),
        )
        v_th_px = (
            v0_px[0] + g * (full_th_px[0] - v0_px[0]),
            v0_px[1] + g * (full_th_px[1] - v0_px[1]),
        )
        return v0_px, v_idx_px, v_th_px

    def _draw_effect(self, frame: np.ndarray, now: float) -> None:
        h_img, w_img = frame.shape[:2]
        state_age = max(0.0, now - self._state_since)
        v0_px, v_idx_px, v_th_px = self.get_current_triangle_pixels(w_img, h_img)
        spark_tex = _get_portal_spark_sprite()

        if self.state == "fade_out":
            p = _clamp(state_age / FADE_OUT_DURATION, 0.0, 1.0)
            opacity = (1.0 - p) ** 1.35
        else:
            opacity = _clamp(0.55 + 0.45 * (self._growth / max(ACTIVE_TRIANGLE_OPENNESS, 1e-4)), 0.45, 0.96)

        if opacity <= 0.01:
            return

        # Always render the bright flickering electric seed at the L-corner V0
        flicker = 0.84 + 0.16 * math.sin(now * 26.0)
        seed_r = max(7.0, self._hand_scale * h_img * (0.14 + 0.06 * math.sin(now * 15.0)))
        self._composite_spark(frame, spark_tex, v0_px[0], v0_px[1], radius=seed_r, opacity=opacity * flicker)

        if self.state == "spark_seed" or self._growth < 0.18:
            # Draw miniature crackling electric tendrils around the L-corner seed
            for k in range(3):
                ang = now * 9.0 + k * 2.1
                jr = seed_r * 0.75
                jx = int(round(v0_px[0] + math.cos(ang) * jr))
                jy = int(round(v0_px[1] + math.sin(ang) * jr))
                cv2.line(
                    frame,
                    (int(round(v0_px[0])), int(round(v0_px[1]))),
                    (jx, jy),
                    ELECTRIC_CYAN if k % 2 == 0 else SOFT_WHITE,
                    1,
                    cv2.LINE_AA,
                )
            return

        leg1 = distance_2d(v0_px, v_idx_px)
        leg2 = distance_2d(v0_px, v_th_px)
        if min(leg1, leg2) < 4.0:
            return

        pts_per_edge = 30
        pts, normals, wave_env = sample_right_triangle_perimeter(
            v0_px, v_idx_px, v_th_px, points_per_edge=pts_per_edge
        )

        # How much of the hypotenuse (Edge 1: V_idx <-> V_th) is connected:
        # 0.0 when growth <= HYPOTENUSE_START_OPENNESS, smoothly zipping to 1.0 as growth -> ACTIVE_TRIANGLE_OPENNESS
        hyp_completion = _clamp(
            (self._growth - HYPOTENUSE_START_OPENNESS) / max(ACTIVE_TRIANGLE_OPENNESS - HYPOTENUSE_START_OPENNESS, 1e-4),
            0.0,
            1.0,
        )

        # 1. Soft blurred / hazy energy field inside the triangle (ramping in as the membrane forms)
        if hyp_completion > 0.15:
            membrane_opacity = opacity * _ease_out_cubic(hyp_completion)
            _apply_triangle_interior_blur(frame, pts, opacity=membrane_opacity, now=now)

        # 2. Animated electric energy strings along the two legs and the zipping hypotenuse
        num_pts = len(pts)
        s = np.linspace(0.0, 1.0, num_pts, endpoint=False, dtype=np.float32)
        wave_amp = _clamp(min(leg1, leg2) * 0.036, 1.0, 3.2)

        disp1 = (
            wave_amp
            * wave_env
            * (
                0.65 * np.sin(2.0 * np.pi * (5.0 * s - now * 3.0))
                + 0.35 * np.cos(2.0 * np.pi * (9.0 * s + now * 4.4))
            )
        )
        disp2 = (
            wave_amp
            * wave_env
            * (
                0.65 * np.cos(2.0 * np.pi * (5.0 * s + now * 3.2))
                + 0.35 * np.sin(2.0 * np.pi * (8.0 * s - now * 3.9))
            )
        )

        strand_cyan = pts + normals * disp1[:, None]
        strand_violet = pts + normals * disp2[:, None]

        pad = int(math.ceil(wave_amp * 2.5 + 16))
        x0 = max(0, int(math.floor(float(pts[:, 0].min()) - pad)))
        x1 = min(w_img, int(math.ceil(float(pts[:, 0].max()) + pad)))
        y0 = max(0, int(math.floor(float(pts[:, 1].min()) - pad)))
        y1 = min(h_img, int(math.ceil(float(pts[:, 1].max()) + pad)))
        if x1 <= x0 or y1 <= y0:
            return

        offset = np.array([[x0, y0]], dtype=np.float32)
        p_base_local = np.rint(pts - offset).astype(np.int32)
        p_cyan_local = np.rint(strand_cyan - offset).astype(np.int32)
        p_violet_local = np.rint(strand_violet - offset).astype(np.int32)

        # Build active polyline segments:
        # Edge 0 (indices 0..N-1): V0 -> V_idx (always active during stretching)
        # Edge 2 (indices 2N..3N-1): V_th -> V0 (always active during stretching)
        # Edge 1 (indices N..2N-1): Hypotenuse V_idx <-> V_th (zips closed as hyp_completion -> 1.0)
        n_e = pts_per_edge
        if hyp_completion >= 0.98:
            segments = [np.arange(num_pts)]
            closed = True
        else:
            leg_idx_seg = np.arange(0, n_e + 1)
            leg_th_seg = np.append(np.arange(2 * n_e, 3 * n_e), 0)
            segments = [leg_idx_seg, leg_th_seg]
            closed = False
            if hyp_completion > 0.04:
                half_span = max(2, int(round(0.5 * n_e * hyp_completion)))
                hyp_from_idx = np.arange(n_e, min(2 * n_e, n_e + half_span))
                hyp_from_th = np.arange(max(n_e, 2 * n_e - half_span), 2 * n_e + 1)
                segments.extend([hyp_from_idx, hyp_from_th])

        roi = frame[y0:y1, x0:x1]
        glow_layer = np.zeros_like(roi)

        for seg in segments:
            cv2.polylines(glow_layer, [p_cyan_local[seg]], closed, NEON_BLUE, thickness=5, lineType=cv2.LINE_AA)
            cv2.polylines(glow_layer, [p_violet_local[seg]], closed, VIOLET_ACCENT, thickness=4, lineType=cv2.LINE_AA)
        glow_layer = cv2.GaussianBlur(glow_layer, (13, 13), 3.8)

        line_layer = glow_layer.copy()
        for seg in segments:
            cv2.polylines(line_layer, [p_violet_local[seg]], closed, VIOLET_ACCENT, thickness=2, lineType=cv2.LINE_AA)
            cv2.polylines(line_layer, [p_cyan_local[seg]], closed, ELECTRIC_CYAN, thickness=2, lineType=cv2.LINE_AA)
            cv2.polylines(line_layer, [p_base_local[seg]], closed, SOFT_WHITE, thickness=1, lineType=cv2.LINE_AA)

        blend_alpha = _clamp(opacity * flicker * 0.94, 0.0, 1.0)
        roi_f = roi.astype(np.float32)
        line_f = line_layer.astype(np.float32) * blend_alpha
        combined = roi_f + line_f - (roi_f * line_f) / 360.0
        np.clip(combined, 0.0, 255.0, out=combined)
        roi[:] = combined.astype(np.uint8)

        # 3. Brighter corner nodes at V0, V_idx, V_th & traveling edge sparks
        tip_r = _clamp(min(leg1, leg2) * 0.15, 5.0, 12.0)
        self._composite_spark(frame, spark_tex, v_idx_px[0], v_idx_px[1], radius=tip_r, opacity=opacity * 0.88)
        self._composite_spark(frame, spark_tex, v_th_px[0], v_th_px[1], radius=tip_r, opacity=opacity * 0.88)

        for s_off, speed, phase in self._edge_sparks:
            s_cur = (s_off + now * speed) % 1.0
            # Skip unbridged middle of hypotenuse when still zipping open
            if hyp_completion < 0.95 and (1.0 / 3.0) < s_cur < (2.0 / 3.0):
                edge_frac = (s_cur - 1.0 / 3.0) * 3.0
                if abs(edge_frac - 0.5) < 0.5 * (1.0 - hyp_completion):
                    continue
            idx = int(s_cur * num_pts) % num_pts
            sx = float(strand_cyan[idx, 0])
            sy = float(strand_cyan[idx, 1])
            twinkle = 0.45 + 0.55 * (math.sin(now * 12.0 + phase) ** 2)
            sr = _clamp(min(leg1, leg2) * 0.09 * (0.8 + 0.25 * twinkle), 3.0, 7.5)
            self._composite_spark(frame, spark_tex, sx, sy, radius=sr, opacity=opacity * 0.88 * twinkle)

    @staticmethod
    def _composite_spark(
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
