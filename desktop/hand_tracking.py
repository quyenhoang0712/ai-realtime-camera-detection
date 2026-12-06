"""
Module: hand_tracking.py
Nhận diện bàn tay (21 landmarks) và đếm số ngón tay (0-5 mỗi bàn tay) theo thời gian thực
sử dụng MediaPipe Hand Landmarker.

Đặc điểm kỹ thuật:
- Hỗ trợ tối đa 2 bàn tay cùng lúc (21 landmarks / bàn tay).
- Đếm ngón tay (Thumb, Index, Middle, Ring, Pinky) dựa trên góc khớp (joint angles)
  và hình học tương đối của lòng bàn tay (relative landmark geometry), không phụ thuộc
  đơn thuần vào so sánh tọa độ X/Y thô.
- Xử lý chính xác đầu vào webcam bị lật gương (mirrored) hoặc không lật gương.
- Làm mượt theo thời gian (temporal smoothing bằng cửa sổ trượt & majority voting) để chống nhấp nháy.
- Trả về 'Unknown' khi độ tin cậy thấp hoặc bàn tay bị khuất/không rõ ràng.
"""

from __future__ import annotations

import math
import shutil
import tempfile
import urllib.request
import zipfile
import zlib
from collections import Counter, deque
from dataclasses import dataclass, field
from pathlib import Path
from typing import Deque, Dict, List, Optional, Sequence, Tuple

import cv2
import numpy as np

# Danh sách 21 kết nối xương bàn tay tiêu chuẩn của MediaPipe
HAND_CONNECTIONS: List[Tuple[int, int]] = [
    # Ngón cái (Thumb)
    (0, 1), (1, 2), (2, 3), (3, 4),
    # Ngón trỏ (Index)
    (0, 5), (5, 6), (6, 7), (7, 8),
    # Ngón giữa (Middle)
    (9, 10), (10, 11), (11, 12),
    # Ngón áp út (Ring)
    (13, 14), (14, 15), (15, 16),
    # Ngón út (Pinky)
    (0, 17), (17, 18), (18, 19), (19, 20),
    # Lòng bàn tay (Palm knuckles)
    (5, 9), (9, 13), (13, 17),
]

# Chỉ số landmark cho 5 ngón tay: (MCP/CMC, PIP/MCP, DIP/IP, TIP)
FINGER_JOINTS: Dict[str, Tuple[int, int, int, int]] = {
    "thumb": (1, 2, 3, 4),
    "index": (5, 6, 7, 8),
    "middle": (9, 10, 11, 12),
    "ring": (13, 14, 15, 16),
    "pinky": (17, 18, 19, 20),
}

DEFAULT_MODEL_URL = (
    "https://storage.googleapis.com/mediapipe-models/"
    "hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task"
)

# Màu sắc riêng cho Hand Skeleton (tách biệt rõ với màu YOLO bounding boxes)
LEFT_HAND_SKELETON_COLOR = (255, 220, 0)     # Cyan sáng (BGR)
RIGHT_HAND_SKELETON_COLOR = (180, 255, 50)   # Xanh ngọc lục bảo (BGR)
UNKNOWN_HAND_SKELETON_COLOR = (200, 200, 200)
LANDMARK_POINT_COLOR = (255, 255, 255)       # Trắng viền nổi bật


@dataclass(frozen=True)
class Point3D:
    """Tọa độ chuẩn hóa 3D của một landmark bàn tay."""
    x: float
    y: float
    z: float = 0.0


@dataclass
class HandDetection:
    """Kết quả phân tích của một bàn tay."""
    label: str  # "Left", "Right", hoặc "Unknown"
    confidence: float
    landmarks: List[Point3D]
    finger_states: Dict[str, bool] = field(default_factory=dict)
    finger_count: Optional[int] = None  # 0..5 hoặc None nếu không đáng tin cậy (Unknown)
    is_reliable: bool = True


@dataclass
class HandTrackingSummary:
    """Tổng hợp kết quả Hand Tracking trên một khung hình."""
    hands: List[HandDetection] = field(default_factory=list)
    left_fingers: Optional[str] = None    # "0".."5", "Unknown", hoặc None (không có tay trái)
    right_fingers: Optional[str] = None   # "0".."5", "Unknown", hoặc None (không có tay phải)
    unknown_hands: List[str] = field(default_factory=list)
    total_fingers: Optional[str] = "0 fingers"


def calculate_angle_deg(a: Tuple[float, float], b: Tuple[float, float], c: Tuple[float, float]) -> float:
    """
    Tính góc trong (độ, 0..180) tại đỉnh B tạo bởi hai vector BA và BC.
    Khi khớp duỗi thẳng, góc tiến tới ~170-180 độ. Khi gập, góc nhỏ hơn ~130 độ.
    """
    ba_x, ba_y = a[0] - b[0], a[1] - b[1]
    bc_x, bc_y = c[0] - b[0], c[1] - b[1]

    norm_ba = math.hypot(ba_x, ba_y)
    norm_bc = math.hypot(bc_x, bc_y)
    if norm_ba < 1e-8 or norm_bc < 1e-8:
        return 0.0

    cos_angle = (ba_x * bc_x + ba_y * bc_y) / (norm_ba * norm_bc)
    cos_angle = max(-1.0, min(1.0, cos_angle))
    return math.degrees(math.acos(cos_angle))


def distance_2d(a: Tuple[float, float], b: Tuple[float, float]) -> float:
    """Khoảng cách Euclid 2D giữa hai điểm."""
    return math.hypot(a[0] - b[0], a[1] - b[1])


def format_finger_count(count: int) -> str:
    return f"{count} {'finger' if count == 1 else 'fingers'}"


def normalize_handedness_label(
    raw_label: Optional[str],
    confidence: float,
    is_mirrored: bool = True,
    min_confidence: float = 0.55,
) -> str:
    """
    Chuẩn hóa nhãn bàn tay ('Left' / 'Right' / 'Unknown').
    MediaPipe Hand Landmarker trả tay trái/phải của người trong ảnh gốc.
    Đảo nhãn nếu đã lật gương ảnh đầu vào để giữ đúng tay của người đó.
    """
    if not raw_label or not math.isfinite(confidence) or confidence < min_confidence:
        return "Unknown"

    cleaned = raw_label.strip().capitalize()
    if cleaned not in ("Left", "Right"):
        return "Unknown"

    if is_mirrored:
        return "Right" if cleaned == "Left" else "Left"
    return cleaned


def has_finite_landmarks(landmarks: Sequence[Point3D]) -> bool:
    return len(landmarks) == 21 and all(
        math.isfinite(point.x) and math.isfinite(point.y) for point in landmarks
    )


def is_hand_geometry_reliable(
    landmarks: Sequence[Point3D],
    confidence: float = 1.0,
    min_confidence: float = 0.55,
    aspect_ratio: float = 1.0,
) -> bool:
    """
    Kiểm tra tính hợp lệ và độ tin cậy của 21 landmarks bàn tay:
    - Đủ 21 điểm.
    - Điểm confidence >= min_confidence.
    - Kích thước lòng bàn tay (Wrist 0 -> Middle MCP 9) đủ lớn (không bị suy biến).
    - Cổ tay, các gốc ngón và đầu ngón nằm trong khung hình.
    """
    if not has_finite_landmarks(landmarks) or not math.isfinite(confidence) or confidence < min_confidence:
        return False

    pts = [(lm.x * aspect_ratio, lm.y) for lm in landmarks]
    palm_length = distance_2d(pts[0], pts[9])
    palm_width = distance_2d(pts[5], pts[17])

    if palm_length < 0.035 or palm_width < 0.025:
        return False

    return all(
        0 <= landmarks[idx].x <= 1 and 0 <= landmarks[idx].y <= 1
        for idx in (0, 4, 5, 8, 9, 12, 13, 16, 17, 20)
    )


def evaluate_finger_states(
    landmarks: Sequence[Point3D],
    aspect_ratio: float = 1.0,
) -> Tuple[Dict[str, bool], int]:
    """
    Xác định trạng thái duỗi (True) hay gập (False) của 5 ngón tay dựa trên:
    1. Góc khớp (PIP, DIP đối với 4 ngón dài; MCP, IP đối với ngón cái).
    2. Khoảng cách hình học tương đối so với cổ tay (Wrist 0) và các khớp gốc (MCP).

    Tham số:
        landmarks: Danh sách 21 điểm Point3D.
        aspect_ratio: Tỷ lệ width / height của khung hình để chuẩn hóa khoảng cách đẳng hướng.

    Trả về:
        (finger_states_dict, total_extended_count)
    """
    if len(landmarks) != 21:
        raise ValueError(f"Cần chính xác 21 landmarks, nhận được {len(landmarks)}")

    pts: List[Tuple[float, float]] = [(lm.x * aspect_ratio, lm.y) for lm in landmarks]
    wrist = pts[0]
    index_mcp = pts[5]
    middle_mcp = pts[9]
    pinky_mcp = pts[17]

    palm_length = max(distance_2d(wrist, middle_mcp), 1e-6)
    palm_width = max(distance_2d(index_mcp, pinky_mcp), 1e-6)

    states: Dict[str, bool] = {}

    # 1. Ngón cái (Thumb: 1=CMC, 2=MCP, 3=IP, 4=TIP)
    t_cmc, t_mcp, t_ip, t_tip = pts[1], pts[2], pts[3], pts[4]
    thumb_mcp_angle = calculate_angle_deg(t_cmc, t_mcp, t_ip)
    thumb_ip_angle = calculate_angle_deg(t_mcp, t_ip, t_tip)

    # Khoảng cách từ đầu ngón cái tới gốc ngón út (17) và gốc ngón trỏ (5) / ngón giữa (9)
    tip_to_pinky_mcp = distance_2d(t_tip, pinky_mcp)
    ip_to_pinky_mcp = distance_2d(t_ip, pinky_mcp)
    mcp_to_pinky_mcp = distance_2d(t_mcp, pinky_mcp)

    tip_to_index_mcp = distance_2d(t_tip, index_mcp)
    tip_to_middle_mcp = distance_2d(t_tip, middle_mcp)
    mcp_to_middle_mcp = distance_2d(t_mcp, middle_mcp)

    thumb_joints_straight = thumb_mcp_angle >= 135.0 and thumb_ip_angle >= 125.0
    thumb_outward_from_palm = (
        tip_to_pinky_mcp > ip_to_pinky_mcp + 0.06 * palm_width
        and tip_to_pinky_mcp > mcp_to_pinky_mcp + 0.10 * palm_width
    )
    thumb_not_tucked = (
        tip_to_index_mcp > 0.42 * palm_length
        and tip_to_middle_mcp > 0.80 * mcp_to_middle_mcp
    )

    states["thumb"] = bool(thumb_joints_straight and thumb_outward_from_palm and thumb_not_tucked)

    # 2. Bốn ngón còn lại (Index, Middle, Ring, Pinky)
    for finger_name in ("index", "middle", "ring", "pinky"):
        mcp_idx, pip_idx, dip_idx, tip_idx = FINGER_JOINTS[finger_name]
        mcp_pt = pts[mcp_idx]
        pip_pt = pts[pip_idx]
        dip_pt = pts[dip_idx]
        tip_pt = pts[tip_idx]

        pip_angle = calculate_angle_deg(mcp_pt, pip_pt, dip_pt)
        dip_angle = calculate_angle_deg(pip_pt, dip_pt, tip_pt)

        tip_to_wrist = distance_2d(tip_pt, wrist)
        dip_to_wrist = distance_2d(dip_pt, wrist)
        pip_to_wrist = distance_2d(pip_pt, wrist)
        mcp_to_wrist = distance_2d(mcp_pt, wrist)

        joints_straight = pip_angle >= 135.0 and dip_angle >= 125.0
        radial_extension = (
            tip_to_wrist > dip_to_wrist
            and tip_to_wrist > pip_to_wrist + 0.12 * palm_length
            and tip_to_wrist > mcp_to_wrist + 0.25 * palm_length
        )

        states[finger_name] = bool(joints_straight and radial_extension)

    total_count = sum(1 for extended in states.values() if extended)
    return states, total_count


class TemporalFingerSmoother:
    """
    Làm mượt kết quả đếm ngón tay theo thời gian (Temporal Smoothing)
    bằng cửa sổ trượt (sliding window) và biểu quyết đa số (majority vote)
    nhằm triệt tiêu hiện tượng nhấp nháy (flickering) giữa các frame.
    """

    def __init__(self, window_size: int = 5) -> None:
        if window_size < 1:
            raise ValueError("window_size phải >= 1")
        self.window_size = window_size
        self._history: Dict[str, Deque[Optional[int]]] = {}

    def reset_slot(self, slot_key: str) -> None:
        """Xóa lịch sử của một bàn tay khi bàn tay rời khỏi khung hình."""
        self._history.pop(slot_key, None)

    def update_slot(self, slot_key: str, count: Optional[int]) -> Optional[int]:
        """
        Cập nhật giá trị đếm mới cho slot_key và trả về giá trị đã làm mượt.
        count = None biểu thị trạng thái 'Unknown' (không đáng tin cậy).
        """
        if slot_key not in self._history:
            self._history[slot_key] = deque(maxlen=self.window_size)

        buf = self._history[slot_key]
        buf.append(count)

        # Đếm tần suất xuất hiện trong cửa sổ; ưu tiên mẫu mới nhất nếu hòa
        counts = Counter(buf)
        best_val: Optional[int] = count
        best_freq = -1
        for val in reversed(buf):
            freq = counts[val]
            if freq > best_freq:
                best_freq = freq
                best_val = val
        return best_val


def is_hand_model_bundle(path: Path) -> bool:
    try:
        with zipfile.ZipFile(path) as bundle:
            files = {"hand_detector.tflite", "hand_landmarks_detector.tflite"}
            if not files.issubset(bundle.namelist()):
                return False
            for name in files:
                with bundle.open(name) as model:
                    if model.read(8)[4:] != b"TFL3":
                        return False
            return bundle.testzip() is None
    except (OSError, RuntimeError, zipfile.BadZipFile, zlib.error):
        return False


def ensure_hand_landmarker_model(model_path: str | Path) -> str:
    """Tải model mặc định nếu thiếu hoặc hỏng và chỉ lưu sau khi kiểm tra."""
    path = Path(model_path)
    if is_hand_model_bundle(path):
        return str(path)

    print(f"[INFO] Đang tải MediaPipe Hand Landmarker model về: {path} ...")
    temporary_path = None
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=path.parent, prefix=f".{path.name}-", delete=False) as temporary:
            temporary_path = Path(temporary.name)
            with urllib.request.urlopen(DEFAULT_MODEL_URL, timeout=20) as response:
                shutil.copyfileobj(response, temporary)
        if not is_hand_model_bundle(temporary_path):
            raise ValueError("Gói model tải về bị hỏng hoặc thiếu tệp TFLite.")
        temporary_path.replace(path)
    except (OSError, ValueError) as exc:
        raise RuntimeError(
            f"Không thể cài model Hand Landmarker mặc định tại '{path}': {exc}"
        ) from exc
    finally:
        if temporary_path is not None:
            temporary_path.unlink(missing_ok=True)
    return str(path)


class HandTracker:
    """
    Bộ theo dõi bàn tay và đếm ngón tay thời gian thực sử dụng MediaPipe Hand Landmarker.
    """

    def __init__(
        self,
        model_path: Optional[str] = None,
        max_num_hands: int = 2,
        min_hand_detection_confidence: float = 0.50,
        min_hand_presence_confidence: float = 0.50,
        min_tracking_confidence: float = 0.50,
        min_handedness_confidence: float = 0.55,
        smoothing_window: int = 5,
        is_mirrored: bool = True,
    ) -> None:
        import mediapipe as mp
        from mediapipe.tasks.python import BaseOptions, vision

        self._mp = mp
        self.is_mirrored = is_mirrored
        self.min_handedness_confidence = min_handedness_confidence
        self.smoother = TemporalFingerSmoother(window_size=smoothing_window)
        self._hands_per_label = {"Left": 0, "Right": 0}

        if model_path is None:
            resolved_path = ensure_hand_landmarker_model(
                Path(__file__).resolve().parents[1] / "hand_landmarker.task"
            )
        else:
            path = Path(model_path).expanduser()
            if not path.is_file():
                raise FileNotFoundError(f"Không tìm thấy tệp --hand-model: {path}")
            resolved_path = str(path)

        options = vision.HandLandmarkerOptions(
            base_options=BaseOptions(model_asset_path=resolved_path),
            running_mode=vision.RunningMode.VIDEO,
            num_hands=max_num_hands,
            min_hand_detection_confidence=min_hand_detection_confidence,
            min_hand_presence_confidence=min_hand_presence_confidence,
            min_tracking_confidence=min_tracking_confidence,
        )
        self._landmarker = vision.HandLandmarker.create_from_options(options)
        self._last_timestamp_ms = 0

    def process_frame(self, frame_bgr: np.ndarray, timestamp_ms: Optional[int] = None) -> HandTrackingSummary:
        """
        Phát hiện bàn tay và đếm ngón tay trên một khung hình BGR.
        Sử dụng cùng luồng khung hình với YOLO mà không mở webcam lần thứ hai.
        """
        h_img, w_img = frame_bgr.shape[:2]
        aspect_ratio = float(w_img) / float(max(h_img, 1))

        if timestamp_ms is None:
            now_ms = int(cv2.getTickCount() / cv2.getTickFrequency() * 1000)
        else:
            now_ms = int(timestamp_ms)

        # MediaPipe VIDEO mode yêu cầu timestamp tăng đơn điệu nghiêm ngặt
        if now_ms <= self._last_timestamp_ms:
            now_ms = self._last_timestamp_ms + 1
        self._last_timestamp_ms = now_ms

        frame_rgb = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2RGB)
        mp_image = self._mp.Image(image_format=self._mp.ImageFormat.SRGB, data=frame_rgb)
        result = self._landmarker.detect_for_video(mp_image, now_ms)

        raw_hands: List[HandDetection] = []
        if result and result.hand_landmarks:
            for idx, lm_list in enumerate(result.hand_landmarks):
                points = [Point3D(x=float(lm.x), y=float(lm.y), z=float(getattr(lm, "z", 0.0))) for lm in lm_list]

                raw_label: Optional[str] = None
                score: float = 0.0
                if result.handedness and idx < len(result.handedness) and len(result.handedness[idx]) > 0:
                    cat = result.handedness[idx][0]
                    raw_label = getattr(cat, "category_name", None) or getattr(cat, "display_name", None)
                    score = float(getattr(cat, "score", 0.0))

                label = normalize_handedness_label(
                    raw_label=raw_label,
                    confidence=score,
                    is_mirrored=self.is_mirrored,
                    min_confidence=self.min_handedness_confidence,
                )

                reliable = label != "Unknown" and is_hand_geometry_reliable(
                    landmarks=points,
                    confidence=score,
                    min_confidence=self.min_handedness_confidence,
                    aspect_ratio=aspect_ratio,
                )

                finger_states, raw_count = evaluate_finger_states(points, aspect_ratio) if reliable else ({}, None)
                raw_hands.append(
                    HandDetection(
                        label=label,
                        confidence=score,
                        landmarks=points,
                        finger_states=finger_states,
                        finger_count=raw_count,
                        is_reliable=reliable,
                    )
                )

        return self._summarize_and_smooth(raw_hands)

    def _summarize_and_smooth(self, hands: List[HandDetection]) -> HandTrackingSummary:
        """Áp dụng temporal smoothing và tổng hợp thông tin hiển thị."""
        displays = {}
        counts = []
        for label, previous_count in self._hands_per_label.items():
            group = sorted(
                (hand for hand in hands if hand.label == label),
                key=lambda hand: (
                    hand.landmarks[0].x
                    if hand.landmarks and math.isfinite(hand.landmarks[0].x)
                    else math.inf
                ),
            )
            # Thứ tự theo cổ tay giữ riêng lịch sử cho hai tay cùng nhãn
            # khi MediaPipe đổi thứ tự trả về. Xóa lịch sử nếu nhóm đổi số tay.
            if len(group) != previous_count:
                for index in range(previous_count):
                    self.smoother.reset_slot(f"{label}_{index}")
            self._hands_per_label[label] = len(group)
            parts = []
            for index, hand in enumerate(group):
                if hand.is_reliable and hand.finger_count is not None:
                    hand.finger_count = self.smoother.update_slot(f"{label}_{index}", hand.finger_count)
                if not hand.is_reliable or hand.finger_count is None:
                    parts.append("Unknown")
                    continue
                counts.append(hand.finger_count)
                parts.append(format_finger_count(hand.finger_count))
            displays[label] = " / ".join(parts) or None

        unknown_displays = ["Unknown" for hand in hands if hand.label == "Unknown"]
        numeric_total = sum(counts)
        total_str = format_finger_count(numeric_total)
        if len(counts) < len(hands):
            total_str = f"{numeric_total}+ (Unknown)" if counts else "Unknown"

        return HandTrackingSummary(
            hands=hands,
            left_fingers=displays["Left"],
            right_fingers=displays["Right"],
            unknown_hands=unknown_displays,
            total_fingers=total_str,
        )

    def close(self) -> None:
        """Giải phóng tài nguyên MediaPipe HandLandmarker."""
        if getattr(self, "_landmarker", None) is not None:
            try:
                self._landmarker.close()
            except Exception:
                pass
            self._landmarker = None


def draw_hand_landmarks(frame: np.ndarray, summary: HandTrackingSummary, show_landmarks: bool = True) -> None:
    """
    Vẽ 21 landmarks, khung xương bàn tay (skeleton connections) và nhãn số ngón tay
    trực tiếp lên khung hình camera với bảng màu tách biệt khỏi YOLO bounding boxes.
    """
    if not summary.hands:
        return

    h_img, w_img = frame.shape[:2]

    for hand in summary.hands:
        if not has_finite_landmarks(hand.landmarks):
            continue

        if hand.label == "Left":
            skeleton_color = LEFT_HAND_SKELETON_COLOR
        elif hand.label == "Right":
            skeleton_color = RIGHT_HAND_SKELETON_COLOR
        else:
            skeleton_color = UNKNOWN_HAND_SKELETON_COLOR

        pixel_pts: List[Tuple[int, int]] = []
        for lm in hand.landmarks:
            px = max(0, min(w_img - 1, int(round(lm.x * w_img))))
            py = max(0, min(h_img - 1, int(round(lm.y * h_img))))
            pixel_pts.append((px, py))

        if show_landmarks:
            # Vẽ các đoạn nối xương bàn tay
            for start_idx, end_idx in HAND_CONNECTIONS:
                pt1 = pixel_pts[start_idx]
                pt2 = pixel_pts[end_idx]
                cv2.line(frame, pt1, pt2, skeleton_color, thickness=2, lineType=cv2.LINE_AA)

            # Vẽ 21 khớp landmark
            for idx, (px, py) in enumerate(pixel_pts):
                radius = 5 if idx in (0, 4, 8, 12, 16, 20) else 4
                cv2.circle(frame, (px, py), radius, skeleton_color, thickness=cv2.FILLED, lineType=cv2.LINE_AA)
                cv2.circle(frame, (px, py), radius, LANDMARK_POINT_COLOR, thickness=1, lineType=cv2.LINE_AA)

        # Vẽ nhãn ngắn gọn ngay cạnh cổ tay / bàn tay
        wrist_x, wrist_y = pixel_pts[0]
        if hand.label == "Unknown":
            tag = "Hand: Unknown"
        else:
            tag = f"{hand.label}: {hand.finger_count if hand.finger_count is not None else 'Unknown'}"

        font = cv2.FONT_HERSHEY_SIMPLEX
        font_scale = 0.55
        thickness = 2
        (tw, th), baseline = cv2.getTextSize(tag, font, font_scale, thickness)
        tx = max(6, min(w_img - tw - 12, wrist_x - tw // 2))
        ty = min(h_img - 10, wrist_y + th + 18)

        cv2.rectangle(
            frame,
            (tx - 4, ty - th - 4),
            (tx + tw + 4, ty + baseline + 2),
            (25, 25, 25),
            thickness=cv2.FILLED,
        )
        cv2.rectangle(
            frame,
            (tx - 4, ty - th - 4),
            (tx + tw + 4, ty + baseline + 2),
            skeleton_color,
            thickness=1,
        )
        cv2.putText(
            frame,
            tag,
            (tx, ty),
            font,
            font_scale,
            skeleton_color,
            thickness,
            lineType=cv2.LINE_AA,
        )
