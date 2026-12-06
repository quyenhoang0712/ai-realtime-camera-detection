"""
Two-Hand Rotating 3D Holographic Energy Cube with Glass Blur Interior,
Orb Collapse, and Energy Burst Animation.

Controlled by keyboard shortcut 'G'.

7-State Machine:
  idle -> energy_seed -> opening -> rotating_cube -> collapsing -> burst -> fade_out -> idle

Features:
- Real 3D cube geometry:
    * 8 vertices in 3D local coordinates, 12 edges, and 6 quad faces.
    * Frame-rate-independent 3D rotation matrices around X (12 deg/s) and Y (20 deg/s) axes.
    * Perspective projection from 3D coordinates to the 2D webcam frame.
    * Depth-sorted (Painter's algorithm) translucent glass faces and depth-cued glowing edges.
- Hand interaction:
    * Two hands close together spawn a glowing energy seed between the palms.
    * Moving hands apart unfolds and scales the 3D cube continuously with hand distance,
      compensated by palm size and temporally smoothed.
    * Moving hands closer shrinks the cube into a glowing orb, triggering a subtle energy
      burst and shockwave ring before resetting.
    * Temporary tracking loss holds state briefly and fades out gracefully without exploding.
"""

from __future__ import annotations

import math
import random
from dataclasses import dataclass
from functools import lru_cache
from typing import Literal, Optional, Sequence, Tuple

import cv2
import numpy as np

from hand_tracking import FINGER_JOINTS, HandDetection, distance_2d, has_finite_landmarks
from heart_effects import detect_heart_gestures


EnergyBoxState = Literal[
    "idle",
    "energy_seed",
    "opening",
    "rotating_cube",
    "collapsing",
    "burst",
    "fade_out",
]
Point = Tuple[float, float]

# Timing constants (seconds)
ACTIVATION_HOLD_SECONDS = 0.14
TRACKING_GRACE_SECONDS = 0.25
MAX_FRAME_GAP = 0.35
OPENING_DURATION = 0.24
COLLAPSE_SHRINK_DURATION = 0.22
ORB_COMPRESS_DURATION = 0.22
COLLAPSE_TOTAL_DURATION = COLLAPSE_SHRINK_DURATION + ORB_COMPRESS_DURATION
BURST_DURATION = 0.40
FADE_OUT_DURATION = 0.25
POST_BURST_COOLDOWN = 0.20

# Distance thresholds (in frame-height aspect-corrected units)
SEED_MIN_DIST_ABS = 0.055
MIN_OPEN_DIST_ABS = 0.17
MIN_OPEN_DIST_PALM_MULT = 1.10
MAX_CLOSE_DIST_ABS = 0.125
MAX_CLOSE_DIST_PALM_MULT = 0.78

# 3D Rotation speeds (degrees / second)
ROT_SPEED_X_DEG = 12.0
ROT_SPEED_Y_DEG = 20.0
INITIAL_PITCH_X_DEG = 20.0
INITIAL_YAW_Y_DEG = 32.0
CAMERA_FOV_DISTANCE = 4.2

# Cube size clamp (fraction of frame height for cube half-extent)
MIN_CUBE_HALF_SCALE = 0.045
MAX_CUBE_HALF_SCALE = 0.22

MAX_BURST_PARTICLES = 20

# Canonical 3D Cube Geometry: 8 vertices in [-1, 1]^3
CUBE_VERTICES_3D = np.array(
    [
        [-1.0, -1.0, -1.0],  # 0: back-top-left
        [1.0, -1.0, -1.0],   # 1: back-top-right
        [1.0, 1.0, -1.0],    # 2: back-bottom-right
        [-1.0, 1.0, -1.0],   # 3: back-bottom-left
        [-1.0, -1.0, 1.0],   # 4: front-top-left
        [1.0, -1.0, 1.0],    # 5: front-top-right
        [1.0, 1.0, 1.0],     # 6: front-bottom-right
        [-1.0, 1.0, 1.0],    # 7: front-bottom-left
    ],
    dtype=np.float32,
)

# 12 Cube Edges (pairs of vertex indices)
CUBE_EDGES: Tuple[Tuple[int, int], ...] = (
    (0, 1), (1, 2), (2, 3), (3, 0),  # back face edges
    (4, 5), (5, 6), (6, 7), (7, 4),  # front face edges
    (0, 4), (1, 5), (2, 6), (3, 7),  # connecting depth edges
)

# 6 Cube Faces (quads of 4 vertex indices)
CUBE_FACES: Tuple[Tuple[int, int, int, int], ...] = (
    (4, 5, 6, 7),  # Front (+Z)
    (1, 0, 3, 2),  # Back (-Z)
    (5, 1, 2, 6),  # Right (+X)
    (0, 4, 7, 3),  # Left (-X)
    (7, 6, 2, 3),  # Bottom (+Y)
    (0, 1, 5, 4),  # Top (-Y)
)

# Sci-fi Holographic Palette (BGR)
PLASMA_CYAN = (255, 240, 80)
PLASMA_ELECTRIC_BLUE = (255, 165, 45)
PLASMA_PURPLE = (242, 95, 195)
PLASMA_DEEP_VIOLET = (205, 60, 145)
PLASMA_CORE_WHITE = (255, 252, 240)


def _clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, val))


def _ease_out_cubic(t: float) -> float:
    c = _clamp(t, 0.0, 1.0)
    inv = 1.0 - c
    return 1.0 - inv * inv * inv


def _ease_in_out_cubic(t: float) -> float:
    c = _clamp(t, 0.0, 1.0)
    if c < 0.5:
        return 4.0 * c * c * c
    inv = -2.0 * c + 2.0
    return 1.0 - (inv * inv * inv) * 0.5


def _smoothstep_array(edge0: float, edge1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - edge0) / max(edge1 - edge0, 1e-6), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def rotation_matrix_xy(angle_x_deg: float, angle_y_deg: float) -> np.ndarray:
    """
    Construct the 3x3 rotation matrix R = R_x(angle_x) @ R_y(angle_y)
    for rotating the 3D cube around its X and Y axes.
    """
    rx = math.radians(angle_x_deg)
    ry = math.radians(angle_y_deg)
    cx, sx = math.cos(rx), math.sin(rx)
    cy, sy = math.cos(ry), math.sin(ry)

    rot_x = np.array(
        [
            [1.0, 0.0, 0.0],
            [0.0, cx, -sx],
            [0.0, sx, cx],
        ],
        dtype=np.float32,
    )
    rot_y = np.array(
        [
            [cy, 0.0, sy],
            [0.0, 1.0, 0.0],
            [-sy, 0.0, cy],
        ],
        dtype=np.float32,
    )
    return rot_x @ rot_y


def project_cube_vertices(
    center_x: float,
    center_y: float,
    cube_half_size_px: float,
    angle_x_deg: float,
    angle_y_deg: float,
    fov_distance: float = CAMERA_FOV_DISTANCE,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """
    Rotate the 8 canonical 3D cube vertices by (angle_x_deg, angle_y_deg) and project them
    into 2D webcam pixel coordinates using perspective division.

    Returns:
      - pts_2d: shape (8, 2) float32 array of (x_px, y_px)
      - rotated_3d: shape (8, 3) float32 array of rotated (X, Y, Z) in local units
      - persp_weights: shape (8,) float32 array of perspective scale factors
    """
    rot = rotation_matrix_xy(angle_x_deg, angle_y_deg)
    rotated = CUBE_VERTICES_3D @ rot.T

    z = rotated[:, 2]
    denom = np.maximum(fov_distance - z, 0.5)
    persp = fov_distance / denom

    px = center_x + cube_half_size_px * rotated[:, 0] * persp
    py = center_y + cube_half_size_px * rotated[:, 1] * persp
    pts_2d = np.column_stack((px, py)).astype(np.float32)
    return pts_2d, rotated, persp.astype(np.float32)


@lru_cache(maxsize=1)
def _get_plasma_orb_sprite(size: int = 96) -> np.ndarray:
    """Pre-render a premultiplied float32 BGRA glowing cyan-blue-purple plasma orb sprite."""
    coords = np.linspace(-1.0, 1.0, size, dtype=np.float32)
    u, v = np.meshgrid(coords, coords)
    r = np.sqrt(u * u + v * v)

    core = np.exp(-((r / 0.22) ** 2))
    mid_cyan = np.exp(-((r / 0.46) ** 2))
    outer_purple = np.exp(-((r / 0.72) ** 2))
    ring = 0.35 * np.exp(-((r - 0.38) ** 2) / (2.0 * 0.09 ** 2))
    edge_fade = 1.0 - _smoothstep_array(0.65, 1.0, r)

    alpha = np.clip((0.85 * core + 0.55 * mid_cyan + 0.35 * outer_purple + ring) * edge_fade, 0.0, 1.0)

    c_white = np.array(PLASMA_CORE_WHITE, dtype=np.float32)
    c_cyan = np.array(PLASMA_CYAN, dtype=np.float32)
    c_purple = np.array(PLASMA_PURPLE, dtype=np.float32)

    w_core = core[..., None]
    w_mid = np.clip(mid_cyan - core * 0.5, 0.0, 1.0)[..., None]
    w_outer = np.clip(outer_purple - mid_cyan * 0.6, 0.0, 1.0)[..., None]
    norm = np.maximum(w_core + w_mid + w_outer, 1e-5)
    bgr = (c_white * w_core + c_cyan * w_mid + c_purple * w_outer) / norm

    sprite = np.empty((size, size, 4), dtype=np.float32)
    sprite[..., :3] = np.clip(bgr * alpha[..., None], 0.0, 255.0)
    sprite[..., 3] = alpha
    return sprite


@lru_cache(maxsize=1)
def _get_plasma_spark_sprite(size: int = 40) -> np.ndarray:
    """Pre-render a 40x40 premultiplied float32 BGRA electric cyan-white spark/corner sprite."""
    coords = np.linspace(-1.0, 1.0, size, dtype=np.float32)
    u, v = np.meshgrid(coords, coords)
    r = np.sqrt(u * u + v * v)

    core = np.exp(-((r / 0.20) ** 2))
    ray_h = np.exp(-(np.abs(v) / 0.05 + np.abs(u) / 0.42))
    ray_v = np.exp(-(np.abs(u) / 0.05 + np.abs(v) / 0.42))
    fade = 1.0 - _smoothstep_array(0.60, 1.0, r)

    alpha = np.clip((core + 0.65 * (ray_h + ray_v)) * fade, 0.0, 1.0)
    c_white = np.array(PLASMA_CORE_WHITE, dtype=np.float32)
    c_cyan = np.array(PLASMA_CYAN, dtype=np.float32)
    mix = np.clip(core + 0.35 * (ray_h + ray_v), 0.0, 1.0)[..., None]
    bgr = c_cyan * (1.0 - mix) + c_white * mix

    sprite = np.empty((size, size, 4), dtype=np.float32)
    sprite[..., :3] = np.clip(bgr * alpha[..., None], 0.0, 255.0)
    sprite[..., 3] = alpha
    return sprite


def _composite_sprite(
    frame: np.ndarray,
    sprite: np.ndarray,
    cx: float,
    cy: float,
    radius: float,
    opacity: float,
) -> None:
    if opacity <= 0.005 or radius < 1.4:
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

    matrix = np.array(
        [
            [scale, 0.0, (cx - x0) - scale * (src_w - 1) * 0.5],
            [0.0, scale, (cy - y0) - scale * (src_h - 1) * 0.5],
        ],
        dtype=np.float32,
    )
    warped = cv2.warpAffine(
        sprite,
        matrix,
        (x1 - x0, y1 - y0),
        flags=cv2.INTER_LINEAR,
        borderMode=cv2.BORDER_CONSTANT,
        borderValue=(0.0, 0.0, 0.0, 0.0),
    )

    alpha = warped[..., 3:4] * float(opacity)
    premult = warped[..., :3] * float(opacity)
    target = frame[y0:y1, x0:x1]
    blended = target.astype(np.float32) * (1.0 - alpha) + premult
    np.clip(blended, 0.0, 255.0, out=blended)
    target[:] = blended.astype(np.uint8)


_get_plasma_orb_sprite()
_get_plasma_spark_sprite()


@dataclass(frozen=True)
class TwoHandBoxPose:
    """Normalized two-hand framing pose extracted from MediaPipe landmarks."""
    left_anchor: Point      # Normalized (x, y) in [0, 1]
    right_anchor: Point     # Normalized (x, y) in [0, 1]
    center: Point           # Normalized midpoint (cx, cy) between both palms
    distance: float         # Aspect-corrected Euclidean distance between anchors
    horizontal_sep: float   # Aspect-corrected horizontal distance (right_x - left_x) * aspect
    avg_palm_scale: float   # Average projected palm size in frame-height units
    vertical_span: float    # Average hand vertical aperture
    is_valid_open_pose: bool
    is_valid_seed_pose: bool = False


def _hand_framing_profile(
    hand: HandDetection,
    aspect_ratio: float,
) -> Optional[Tuple[Point, float, float, bool]]:
    lms = hand.landmarks
    if not has_finite_landmarks(lms):
        return None
    if not all(-0.05 <= lms[i].x <= 1.05 and -0.05 <= lms[i].y <= 1.05 for i in (0, 4, 5, 8, 9, 17)):
        return None

    pts = [(p.x * aspect_ratio, p.y) for p in lms]
    palm_len = distance_2d(pts[0], pts[9])
    palm_wid = distance_2d(pts[5], pts[17])
    palm = max(palm_len, palm_wid)
    if palm < 0.035 or palm_len < 0.020:
        return None

    # True anatomical palm center (wrist 0 + four knuckle bases 5, 9, 13, 17)
    ax = 0.20 * (lms[0].x + lms[5].x + lms[9].x + lms[13].x + lms[17].x)
    ay = 0.20 * (lms[0].y + lms[5].y + lms[9].y + lms[13].y + lms[17].y)

    thumb_index_span = distance_2d(pts[4], pts[8])
    ys = [pts[i][1] for i in (0, 4, 8, 12, 16, 20)]
    vertical_extent = max(ys) - min(ys)
    vertical_span = max(thumb_index_span * 1.15, vertical_extent * 0.85, palm * 1.05)

    extended_count = 0
    for fname in ("index", "middle", "ring", "pinky"):
        _, pip_i, _, tip_i = FINGER_JOINTS[fname]
        if distance_2d(pts[0], pts[tip_i]) > distance_2d(pts[0], pts[pip_i]) + 0.08 * palm:
            extended_count += 1
    is_framing_posture = (extended_count >= 2) or (thumb_index_span >= 0.42 * palm)

    return (ax, ay), palm, vertical_span, is_framing_posture


def detect_energy_box_pose(
    hands: Sequence[HandDetection],
    aspect_ratio: float,
) -> Optional[TwoHandBoxPose]:
    """
    Evaluate two detected hands to determine their palm midpoint, separation distance,
    and whether they satisfy the Two-Hand 3D Cube open pose or close-together energy seed pose.
    Invariant to left/right hand label swapping and webcam mirroring.
    """
    if len(hands) < 2:
        return None

    heart_gestures = detect_heart_gestures(hands, aspect_ratio)
    if any(g.kind == "two-hand" for g in heart_gestures):
        return None

    profiles = []
    for hand in hands[:2]:
        prof = _hand_framing_profile(hand, aspect_ratio)
        if prof is not None:
            profiles.append(prof)

    if len(profiles) < 2:
        return None

    # Sort horizontally by display X so left/right label swaps or mirroring never break ordering
    profiles.sort(key=lambda item: item[0][0])
    (lx, ly), l_palm, l_span, l_open = profiles[0]
    (rx, ry), r_palm, r_span, r_open = profiles[1]

    if min(l_palm, r_palm) < 0.45 * max(l_palm, r_palm):
        return None

    avg_palm = 0.5 * (l_palm + r_palm)
    horiz_sep = (rx - lx) * aspect_ratio
    vert_diff = abs(ry - ly)
    dist = math.hypot(horiz_sep, ry - ly)

    open_threshold = max(MIN_OPEN_DIST_ABS, MIN_OPEN_DIST_PALM_MULT * avg_palm)
    reasonable_vertical_align = vert_diff <= max(0.36, 2.3 * avg_palm)
    both_framing = l_open and r_open and reasonable_vertical_align and len(heart_gestures) == 0

    is_valid_open = (
        both_framing
        and horiz_sep >= open_threshold * 0.80
        and dist >= open_threshold
    )
    is_valid_seed = (
        both_framing
        and dist >= SEED_MIN_DIST_ABS
        and dist < open_threshold
    )

    center = (0.5 * (lx + rx), 0.5 * (ly + ry))
    avg_span = 0.5 * (l_span + r_span)

    return TwoHandBoxPose(
        left_anchor=(lx, ly),
        right_anchor=(rx, ry),
        center=center,
        distance=dist,
        horizontal_sep=horiz_sep,
        avg_palm_scale=avg_palm,
        vertical_span=avg_span,
        is_valid_open_pose=is_valid_open,
        is_valid_seed_pose=is_valid_seed,
    )


@dataclass
class BurstParticle:
    """Radial plasma particle emitted when the compressed orb bursts."""
    origin: Point
    vx: float
    vy: float
    size: float
    color: Tuple[int, int, int]
    phase: float


def apply_cube_silhouette_blur(
    frame: np.ndarray,
    pts_2d: np.ndarray,
    opacity: float,
) -> None:
    """
    Apply a localized, subtle glass-like background blur strictly inside the 2D convex hull
    silhouette of the projected 3D cube while keeping the rest of the frame sharp.
    """
    if opacity <= 0.02 or len(pts_2d) < 4:
        return

    h_img, w_img = frame.shape[:2]
    hull = cv2.convexHull(np.rint(pts_2d).astype(np.int32))
    pad = 8
    x0 = max(0, int(hull[:, 0, 0].min()) - pad)
    x1 = min(w_img, int(hull[:, 0, 0].max()) + pad)
    y0 = max(0, int(hull[:, 0, 1].min()) - pad)
    y1 = min(h_img, int(hull[:, 0, 1].max()) + pad)
    roi_w = x1 - x0
    roi_h = y1 - y0
    if roi_w < 8 or roi_h < 8:
        return

    roi = frame[y0:y1, x0:x1]

    # Fast downsample -> GaussianBlur -> upscale
    down_w = max(4, roi_w // 3)
    down_h = max(4, roi_h // 3)
    small = cv2.resize(roi, (down_w, down_h), interpolation=cv2.INTER_AREA)
    blurred_small = cv2.GaussianBlur(small, (11, 11), 3.2)
    # Subtle holographic glass tint applied on the small buffer before upscaling (9x faster!)
    glass_tint = np.full_like(blurred_small, (245, 210, 150), dtype=np.uint8)
    tinted_small = cv2.addWeighted(blurred_small, 0.88, glass_tint, 0.12, 0)
    glass_roi = cv2.resize(tinted_small, (roi_w, roi_h), interpolation=cv2.INTER_LINEAR)

    # Smooth antialiased convex-hull silhouette mask computed at 1/2 resolution then upscaled
    local_hull_half = ((hull - np.array([[[x0, y0]]], dtype=np.int32)) // 2).astype(np.int32)
    mask_half = np.zeros((max(4, roi_h // 2), max(4, roi_w // 2)), dtype=np.float32)
    cv2.fillConvexPoly(mask_half, local_hull_half, float(0.58 * opacity), lineType=cv2.LINE_AA)
    mask_half = cv2.GaussianBlur(mask_half, (7, 7), 1.8)
    alpha_mask = cv2.resize(mask_half, (roi_w, roi_h), interpolation=cv2.INTER_LINEAR)[..., None]

    blended = roi.astype(np.float32) * (1.0 - alpha_mask) + glass_roi.astype(np.float32) * alpha_mask
    roi[:] = blended.astype(np.uint8)


class EnergyBoxEffect:
    """
    Two-Hand Rotating 3D Holographic Energy Cube with Glass Blur Interior,
    Orb Collapse, and Energy Burst.
    """

    def __init__(self, rng: Optional[random.Random] = None) -> None:
        self.enabled: bool = True
        self._rng: random.Random = rng if rng is not None else random.Random()
        self.state: EnergyBoxState = "idle"
        self._state_since: float = 0.0
        self._pose_valid_since: Optional[float] = None
        self._last_pose_seen: float = -math.inf
        self._last_frame_time: float = -math.inf
        self._cooldown_until: float = -math.inf

        # Smoothed normalized center & cube scale
        self._cx: float = 0.5
        self._cy: float = 0.5
        self._cube_scale: float = 0.10  # Cube half-size in units of frame height
        self._box_w: float = 0.20       # Alias proportional to cube diameter for compatibility
        self._box_h: float = 0.20
        self._left_anchor: Point = (0.35, 0.5)
        self._right_anchor: Point = (0.65, 0.5)

        # Frame-rate-independent 3D rotation angles (degrees)
        self.angle_x_deg: float = INITIAL_PITCH_X_DEG
        self.angle_y_deg: float = INITIAL_YAW_Y_DEG

        self._collapse_start_scale: float = 0.10

        # 12 subtle edge particles (one per cube edge): (phase_offset, speed)
        self._edge_particles: list[Tuple[float, float]] = [
            ((i * 0.29) % 1.0, 0.42 + 0.12 * (i % 3))
            for i in range(len(CUBE_EDGES))
        ]
        self._burst_particles: list[BurstParticle] = []

    def clear(self) -> None:
        """Reset state machine immediately without triggering collapse."""
        self.state = "idle"
        self._pose_valid_since = None
        self._last_pose_seen = -math.inf
        self._burst_particles.clear()

    def toggle(self) -> None:
        """Toggle the Two-Hand 3D Energy Cube ON/OFF (bound to keyboard shortcut 'G')."""
        self.enabled = not self.enabled
        self.clear()

    def render(self, frame: np.ndarray, hands: Sequence[HandDetection], now: float) -> None:
        """Advance state machine, update 3D rotation, and render the 3D holographic cube."""
        if not self.enabled:
            return

        if now - self._last_frame_time > MAX_FRAME_GAP and self.state in ("idle", "energy_seed", "opening"):
            self._pose_valid_since = None
        self._last_frame_time = now

        h_img, w_img = frame.shape[:2]
        aspect_ratio = float(w_img) / float(max(h_img, 1))

        pose = detect_energy_box_pose(hands, aspect_ratio)
        self._update_state(pose, aspect_ratio, now)

        if self.state == "idle":
            return

        # Frame-rate-independent 3D rotation around X and Y axes
        self.angle_x_deg = (INITIAL_PITCH_X_DEG + now * ROT_SPEED_X_DEG) % 360.0
        self.angle_y_deg = (INITIAL_YAW_Y_DEG + now * ROT_SPEED_Y_DEG) % 360.0

        self._draw_effect(frame, now)

    def _update_target_geometry(self, pose: TwoHandBoxPose, aspect_ratio: float, smoothing: float) -> None:
        """
        Map normalized hand distance (compensated by palm size) to 3D cube size
        and temporally smooth the cube center and scale.
        """
        target_cx, target_cy = pose.center
        # Compensate slightly for camera distance using palm scale while mapping hand separation to cube radius
        palm_ref = _clamp(pose.avg_palm_scale, 0.08, 0.28)
        raw_half_scale = _clamp(
            pose.distance * 0.24 * (0.88 + 0.60 * palm_ref),
            MIN_CUBE_HALF_SCALE,
            MAX_CUBE_HALF_SCALE,
        )

        alpha = _clamp(smoothing, 0.05, 1.0)
        self._cx += alpha * (target_cx - self._cx)
        self._cy += alpha * (target_cy - self._cy)
        self._cube_scale += alpha * (raw_half_scale - self._cube_scale)
        self._box_w = (2.0 * self._cube_scale) / max(aspect_ratio, 1e-4)
        self._box_h = 2.0 * self._cube_scale
        self._left_anchor = (
            self._left_anchor[0] + alpha * (pose.left_anchor[0] - self._left_anchor[0]),
            self._left_anchor[1] + alpha * (pose.left_anchor[1] - self._left_anchor[1]),
        )
        self._right_anchor = (
            self._right_anchor[0] + alpha * (pose.right_anchor[0] - self._right_anchor[0]),
            self._right_anchor[1] + alpha * (pose.right_anchor[1] - self._right_anchor[1]),
        )

    def _transition_to(self, new_state: EnergyBoxState, now: float) -> None:
        self.state = new_state
        self._state_since = now

    def _spawn_burst_particles(self) -> None:
        self._burst_particles.clear()
        rng = self._rng
        palette = (PLASMA_CYAN, PLASMA_ELECTRIC_BLUE, PLASMA_PURPLE, PLASMA_CORE_WHITE)
        for i in range(MAX_BURST_PARTICLES):
            angle = (2.0 * math.pi * i) / MAX_BURST_PARTICLES + rng.uniform(-0.10, 0.10)
            speed = rng.uniform(0.50, 1.05) if (i % 2 == 0) else rng.uniform(0.26, 0.58)
            self._burst_particles.append(
                BurstParticle(
                    origin=(self._cx, self._cy),
                    vx=math.cos(angle) * speed,
                    vy=math.sin(angle) * speed,
                    size=rng.uniform(0.015, 0.032),
                    color=palette[i % len(palette)],
                    phase=rng.uniform(0.0, 2.0 * math.pi),
                )
            )

    def _update_state(self, pose: Optional[TwoHandBoxPose], aspect_ratio: float, now: float) -> None:
        state_age = now - self._state_since

        # 1. IDLE
        if self.state == "idle":
            if now < self._cooldown_until or pose is None or not (pose.is_valid_open_pose or pose.is_valid_seed_pose):
                self._pose_valid_since = None
                return
            if self._pose_valid_since is None:
                self._pose_valid_since = now
                self._update_target_geometry(pose, aspect_ratio, smoothing=1.0)
                return
            self._update_target_geometry(pose, aspect_ratio, smoothing=0.45)
            if now - self._pose_valid_since >= ACTIVATION_HOLD_SECONDS:
                self._last_pose_seen = now
                if pose.is_valid_open_pose:
                    self._transition_to("opening", now)
                else:
                    self._transition_to("energy_seed", now)
            return

        # 2. ENERGY_SEED (Two hands close together -> small glowing energy seed between palms)
        if self.state == "energy_seed":
            if pose is not None and (pose.is_valid_seed_pose or pose.is_valid_open_pose):
                self._last_pose_seen = now
                self._update_target_geometry(pose, aspect_ratio, smoothing=0.42)
                if pose.is_valid_open_pose:
                    self._transition_to("opening", now)
            elif now - self._last_pose_seen > TRACKING_GRACE_SECONDS:
                self._transition_to("fade_out", now)
            return

        # 3. OPENING (Seed transforms and unfolds into the 3D holographic cube)
        if self.state == "opening":
            if pose is not None:
                self._last_pose_seen = now
                self._update_target_geometry(pose, aspect_ratio, smoothing=0.40)
            elif now - self._last_pose_seen > TRACKING_GRACE_SECONDS:
                self._transition_to("fade_out", now)
                return

            if state_age >= OPENING_DURATION:
                self._transition_to("rotating_cube", now)
            return

        # 4. ROTATING_CUBE (Active 3D cube rotating around X & Y axes, scaling with hand separation)
        if self.state == "rotating_cube":
            if pose is not None:
                self._last_pose_seen = now
                close_threshold = max(MAX_CLOSE_DIST_ABS, MAX_CLOSE_DIST_PALM_MULT * pose.avg_palm_scale)
                if pose.distance <= close_threshold or pose.horizontal_sep <= close_threshold * 0.78:
                    self._cx = 0.5 * (self._cx + pose.center[0])
                    self._cy = 0.5 * (self._cy + pose.center[1])
                    self._collapse_start_scale = max(self._cube_scale, MIN_CUBE_HALF_SCALE)
                    self._transition_to("collapsing", now)
                    return

                self._update_target_geometry(pose, aspect_ratio, smoothing=0.38)
            elif now - self._last_pose_seen > TRACKING_GRACE_SECONDS:
                # Graceful fade-out on tracking loss (never falsely explode)
                self._transition_to("fade_out", now)
            return

        # 5. COLLAPSING (Cube shrinks continuously -> compresses into glowing orb)
        if self.state == "collapsing":
            if pose is not None:
                self._cx += 0.35 * (pose.center[0] - self._cx)
                self._cy += 0.35 * (pose.center[1] - self._cy)
            if state_age >= COLLAPSE_TOTAL_DURATION:
                self._spawn_burst_particles()
                self._transition_to("burst", now)
            return

        # 6. BURST (Energy flash + shockwave ring + subtle particle burst)
        if self.state == "burst":
            if state_age >= BURST_DURATION:
                self._cooldown_until = now + POST_BURST_COOLDOWN
                self.clear()
            return

        # 7. FADE_OUT
        if self.state == "fade_out":
            if state_age >= FADE_OUT_DURATION:
                self.clear()
            return

    def _draw_effect(self, frame: np.ndarray, now: float) -> None:
        h_img, w_img = frame.shape[:2]
        state_age = max(0.0, now - self._state_since)
        cx_px = self._cx * w_img
        cy_px = self._cy * h_img
        orb_sprite = _get_plasma_orb_sprite()

        if self.state == "burst":
            self._draw_burst(frame, cx_px, cy_px, state_age)
            return

        if self.state == "energy_seed":
            pulse = 0.85 + 0.15 * math.sin(now * 16.0)
            seed_r = max(16.0, h_img * 0.038 * pulse)
            _composite_sprite(frame, orb_sprite, cx_px, cy_px, radius=seed_r, opacity=0.88 * pulse)
            return

        orb_morph = 0.0
        extra_glow = 0.0

        if self.state == "opening":
            p = _ease_out_cubic(state_age / OPENING_DURATION)
            scale_mult = 0.26 + 0.74 * p
            opacity = _clamp(0.35 + 0.65 * p, 0.25, 1.0)
            pulse_alpha = 0.65 * (1.0 - p)
            _composite_sprite(frame, orb_sprite, cx_px, cy_px, radius=max(18.0, h_img * 0.055), opacity=pulse_alpha)
        elif self.state == "rotating_cube":
            scale_mult = 1.0
            opacity = 0.96
        elif self.state == "fade_out":
            p = _clamp(state_age / FADE_OUT_DURATION, 0.0, 1.0)
            scale_mult = 1.0 - 0.18 * p
            opacity = (1.0 - p) ** 1.4
        elif self.state == "collapsing":
            if state_age < COLLAPSE_SHRINK_DURATION:
                p_shrink = _ease_in_out_cubic(state_age / COLLAPSE_SHRINK_DURATION)
                scale_mult = 1.0 - 0.78 * p_shrink
                orb_morph = p_shrink
                extra_glow = 0.45 * p_shrink
                opacity = 1.0
            else:
                p_comp = _clamp((state_age - COLLAPSE_SHRINK_DURATION) / ORB_COMPRESS_DURATION, 0.0, 1.0)
                vibration = 0.02 * math.sin(now * 50.0)
                scale_mult = max(0.08, 0.22 * (1.0 - 0.45 * _ease_in_out_cubic(p_comp)) + vibration)
                orb_morph = 1.0
                extra_glow = 0.45 + 0.55 * p_comp
                opacity = 1.0
        else:
            return

        base_scale = self._collapse_start_scale if self.state == "collapsing" else self._cube_scale
        cube_half_px = max(10.0, base_scale * h_img * scale_mult)

        # Slightly accelerate rotation during collapse for dynamic vortex compression
        rot_boost = 75.0 * orb_morph
        pts_2d, rotated_3d, persp = project_cube_vertices(
            center_x=cx_px,
            center_y=cy_px,
            cube_half_size_px=cube_half_px,
            angle_x_deg=self.angle_x_deg + rot_boost * 0.6,
            angle_y_deg=self.angle_y_deg + rot_boost,
        )

        # 1. Localized background blur inside the projected 3D cube silhouette
        apply_cube_silhouette_blur(frame, pts_2d, opacity=opacity * (1.0 - 0.4 * orb_morph))

        # 2. Draw depth-sorted translucent glass faces, 12 glowing 3D edges, 8 corners, and edge particles
        self._draw_3d_cube(
            frame=frame,
            pts_2d=pts_2d,
            rotated_3d=rotated_3d,
            persp=persp,
            cx=cx_px,
            cy=cy_px,
            cube_half_px=cube_half_px,
            opacity=opacity,
            orb_morph=orb_morph,
            extra_glow=extra_glow,
            now=now,
        )

    def _draw_3d_cube(
        self,
        frame: np.ndarray,
        pts_2d: np.ndarray,
        rotated_3d: np.ndarray,
        persp: np.ndarray,
        cx: float,
        cy: float,
        cube_half_px: float,
        opacity: float,
        orb_morph: float,
        extra_glow: float,
        now: float,
    ) -> None:
        h_img, w_img = frame.shape[:2]
        pad = int(math.ceil(cube_half_px * 0.45 + 20))
        x0 = max(0, int(math.floor(float(pts_2d[:, 0].min()) - pad)))
        x1 = min(w_img, int(math.ceil(float(pts_2d[:, 0].max()) + pad)))
        y0 = max(0, int(math.floor(float(pts_2d[:, 1].min()) - pad)))
        y1 = min(h_img, int(math.ceil(float(pts_2d[:, 1].max()) + pad)))
        if x1 <= x0 or y1 <= y0:
            return

        offset = np.array([[x0, y0]], dtype=np.float32)
        local_pts = np.rint(pts_2d - offset).astype(np.int32)
        roi = frame[y0:y1, x0:x1]

        # A. Depth-sorted translucent holographic glass faces (Painter's algorithm: back to front)
        face_depths = [
            (face_idx, float(np.mean(rotated_3d[list(face), 2])))
            for face_idx, face in enumerate(CUBE_FACES)
        ]
        face_depths.sort(key=lambda item: item[1])

        shimmer_pulse = 0.5 + 0.5 * math.sin(now * 4.5)
        face_color_layer = np.zeros_like(roi, dtype=np.uint8)

        for face_idx, mean_z in face_depths:
            quad = local_pts[list(CUBE_FACES[face_idx])]
            depth_factor = _clamp((mean_z + 1.2) / 2.4, 0.20, 1.0)
            base_c = (
                (
                    PLASMA_CYAN[0] * (0.55 + 0.15 * shimmer_pulse) + PLASMA_PURPLE[0] * (0.45 - 0.15 * shimmer_pulse),
                    PLASMA_CYAN[1] * (0.55 + 0.15 * shimmer_pulse) + PLASMA_PURPLE[1] * (0.45 - 0.15 * shimmer_pulse),
                    PLASMA_CYAN[2] * (0.55 + 0.15 * shimmer_pulse) + PLASMA_PURPLE[2] * (0.45 - 0.15 * shimmer_pulse),
                )
                if mean_z >= 0.0
                else PLASMA_DEEP_VIOLET
            )
            scaled_c = tuple(int(round(c * depth_factor)) for c in base_c)
            cv2.fillConvexPoly(face_color_layer, quad, scaled_c, lineType=cv2.LINE_AA)

        face_weight = float(0.14 * opacity * (1.0 - 0.6 * orb_morph))
        if face_weight > 0.005:
            cv2.addWeighted(roi, 1.0 - face_weight * 0.5, face_color_layer, face_weight, 0, dst=roi)

        # B. Depth-sorted 12 glowing 3D cube edges, 8 perspective corner nodes, and 12 edge particles
        edge_depths = [
            (edge_idx, 0.5 * float(rotated_3d[u, 2] + rotated_3d[v, 2]))
            for edge_idx, (u, v) in enumerate(CUBE_EDGES)
        ]
        edge_depths.sort(key=lambda item: item[1])

        glow_layer = np.zeros_like(roi)
        line_layer = np.zeros_like(roi)

        for edge_idx, mean_z in edge_depths:
            u, v = CUBE_EDGES[edge_idx]
            p1 = tuple(int(c) for c in local_pts[u])
            p2 = tuple(int(c) for c in local_pts[v])
            is_front = mean_z >= -0.05

            if is_front:
                cv2.line(glow_layer, p1, p2, PLASMA_ELECTRIC_BLUE, thickness=5, lineType=cv2.LINE_AA)
                cv2.line(line_layer, p1, p2, PLASMA_CYAN, thickness=2, lineType=cv2.LINE_AA)
                cv2.line(line_layer, p1, p2, PLASMA_CORE_WHITE, thickness=1, lineType=cv2.LINE_AA)
            else:
                cv2.line(glow_layer, p1, p2, PLASMA_DEEP_VIOLET, thickness=3, lineType=cv2.LINE_AA)
                cv2.line(line_layer, p1, p2, PLASMA_PURPLE, thickness=1, lineType=cv2.LINE_AA)

        # C. 8 Brighter 3D Corner Nodes drawn directly onto glow_layer & line_layer
        if orb_morph < 0.80:
            for v_idx in range(8):
                pt = tuple(int(c) for c in local_pts[v_idx])
                z_val = float(rotated_3d[v_idx, 2])
                is_front_v = z_val >= -0.1
                r_glow = max(3, int(round(cube_half_px * 0.08 * float(persp[v_idx]))))
                r_core = max(2, r_glow // 2)
                cv2.circle(
                    glow_layer,
                    pt,
                    r_glow,
                    PLASMA_CYAN if is_front_v else PLASMA_PURPLE,
                    thickness=cv2.FILLED,
                    lineType=cv2.LINE_AA,
                )
                cv2.circle(
                    line_layer,
                    pt,
                    r_core,
                    PLASMA_CORE_WHITE if is_front_v else PLASMA_CYAN,
                    thickness=cv2.FILLED,
                    lineType=cv2.LINE_AA,
                )

        # D. Subtle energy particles traveling along the 12 cube edges
        if orb_morph < 0.65:
            for edge_idx, (u, v) in enumerate(CUBE_EDGES):
                phase_off, speed = self._edge_particles[edge_idx]
                t_edge = (phase_off + now * speed) % 1.0
                px = int(round(float(local_pts[u, 0] * (1.0 - t_edge) + local_pts[v, 0] * t_edge)))
                py = int(round(float(local_pts[u, 1] * (1.0 - t_edge) + local_pts[v, 1] * t_edge)))
                z_edge = float(rotated_3d[u, 2] * (1.0 - t_edge) + rotated_3d[v, 2] * t_edge)
                r_spark = 3 if z_edge >= 0.0 else 2
                cv2.circle(glow_layer, (px, py), r_spark + 2, PLASMA_CYAN, thickness=cv2.FILLED, lineType=cv2.LINE_AA)
                cv2.circle(line_layer, (px, py), r_spark, PLASMA_CORE_WHITE, thickness=cv2.FILLED, lineType=cv2.LINE_AA)

        # Blur glow_layer at 1/2 resolution for 4x faster Gaussian bloom, then composite via SIMD addWeighted
        gh, gw = max(4, roi.shape[0] // 2), max(4, roi.shape[1] // 2)
        glow_small = cv2.resize(glow_layer, (gw, gh), interpolation=cv2.INTER_AREA)
        glow_small = cv2.GaussianBlur(glow_small, (9, 9), 2.4)
        glow_blurred = cv2.resize(glow_small, (roi.shape[1], roi.shape[0]), interpolation=cv2.INTER_LINEAR)

        edge_weight = float(_clamp(opacity * (0.90 + 0.15 * extra_glow), 0.0, 1.0))
        cv2.addWeighted(roi, 1.0, glow_blurred, 0.85 * edge_weight, 0, dst=roi)
        cv2.addWeighted(roi, 1.0, line_layer, 0.95 * edge_weight, 0, dst=roi)

        # E. Glowing plasma orb core during collapse & compression
        if orb_morph > 0.12:
            orb_sprite = _get_plasma_orb_sprite()
            core_r = max(18.0, cube_half_px * (1.25 + 0.45 * extra_glow))
            _composite_sprite(
                frame,
                orb_sprite,
                cx,
                cy,
                radius=core_r,
                opacity=_clamp(opacity * (0.55 + 0.45 * orb_morph), 0.0, 1.0),
            )

    def _draw_burst(self, frame: np.ndarray, cx: float, cy: float, age: float) -> None:
        h_img, w_img = frame.shape[:2]
        progress = _clamp(age / BURST_DURATION, 0.0, 1.0)
        eased = _ease_out_cubic(progress)

        # 1. Quick energy flash at center
        if progress < 0.55:
            flash_p = progress / 0.55
            flash_opacity = (1.0 - flash_p) ** 1.6 * 0.92
            flash_radius = max(24.0, h_img * (0.06 + 0.14 * _ease_out_cubic(flash_p)))
            _composite_sprite(
                frame,
                _get_plasma_orb_sprite(),
                cx,
                cy,
                radius=flash_radius,
                opacity=flash_opacity,
            )

        # 2. Expanding shockwave ring
        ring_radius = int(round(h_img * (0.03 + 0.24 * eased)))
        ring_alpha = (1.0 - progress) ** 1.35 * 0.85
        if ring_alpha > 0.02 and ring_radius >= 4:
            pad = ring_radius + 12
            x0 = max(0, int(cx - pad))
            x1 = min(w_img, int(cx + pad))
            y0 = max(0, int(cy - pad))
            y1 = min(h_img, int(cy + pad))
            if x1 > x0 and y1 > y0:
                roi = frame[y0:y1, x0:x1]
                ring_layer = np.zeros_like(roi)
                local_center = (int(round(cx - x0)), int(round(cy - y0)))
                thickness = max(1, int(round(5.0 * (1.0 - 0.65 * progress))))
                cv2.circle(ring_layer, local_center, ring_radius, PLASMA_PURPLE, thickness + 3, lineType=cv2.LINE_AA)
                cv2.circle(ring_layer, local_center, ring_radius, PLASMA_CYAN, thickness, lineType=cv2.LINE_AA)
                ring_layer = cv2.GaussianBlur(ring_layer, (7, 7), 2.0)

                roi_f = roi.astype(np.float32)
                ring_f = ring_layer.astype(np.float32) * ring_alpha
                blended = np.clip(roi_f + ring_f, 0.0, 255.0)
                roi[:] = blended.astype(np.uint8)

        # 3. Radial plasma particle burst
        spark_sprite = _get_plasma_spark_sprite()
        orb_sprite = _get_plasma_orb_sprite()
        drag_disp = (1.0 - math.exp(-3.8 * age)) / 3.8
        particle_fade = (1.0 - progress) ** 1.25

        for idx, p in enumerate(self._burst_particles):
            px = p.origin[0] * w_img + p.vx * drag_disp * h_img
            py = p.origin[1] * h_img + p.vy * drag_disp * h_img
            twinkle = 0.45 + 0.55 * (math.sin(p.phase + age * 18.0) ** 2)
            pr = max(4.5, p.size * h_img * (1.15 - 0.40 * progress))
            sprite = spark_sprite if (idx % 2 == 0) else orb_sprite
            _composite_sprite(
                frame,
                sprite,
                px,
                py,
                radius=pr,
                opacity=particle_fade * twinkle * 0.92,
            )
