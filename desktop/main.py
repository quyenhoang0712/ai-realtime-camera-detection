#!/usr/bin/env python3
"""
AI Real-Time Camera Detection — YOLO Object Detection + MediaPipe Hand Tracking & Finger Counting
Tối ưu cho MacBook Apple Silicon M1 (RAM 8 GB).

Tính năng:
- Tự động mở webcam MacBook (ưu tiên AVFoundation backend trên macOS).
- Nhận diện vật thể theo thời gian thực bằng YOLO11n (fallback sang YOLOv8n nếu cần).
- Theo dõi bàn tay (tối đa 2 bàn tay, 21 landmarks/bàn tay) và đếm ngón tay (0–5 ngón/bàn tay)
  theo thời gian thực bằng MediaPipe Hand Landmarker trên cùng luồng camera.
- Hiệu ứng trái tim AR khi giữ cử chỉ trái tim bằng ngón tay hoặc hai bàn tay.
- Tăng tốc phần cứng qua Apple MPS (Metal Performance Shaders), tự động fallback về CPU.
- Hiển thị bảng HUD trực quan gồm 3 khu vực: OBJECT DETECTION, HAND TRACKING, SYSTEM.
- Phím tắt điều khiển trực tiếp:
    [Q] Thoát ứng dụng
    [H] Bật / Tắt Hand Tracking
    [O] Bật / Tắt YOLO Object Detection
    [L] Bật / Tắt hiển thị 21 điểm Landmarks & khung xương bàn tay
    [E] Bật / Tắt hiệu ứng trái tim AR
    [G] Bật / Tắt hiệu ứng Two-Hand 3D Energy Cube
    [P] Bật / Tắt hiệu ứng L-Gesture Energy Portal
    [B] Bật / Tắt hiệu ứng Butterfly Magic
"""

import os

# Bật tự động fallback về CPU cho các toán tử chưa hỗ trợ hoàn toàn trên Apple MPS
# và giảm log C++ không cần thiết từ MediaPipe / LiteRT.
os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "2")
os.environ.setdefault("GLOG_minloglevel", "2")

import argparse
import platform
import sys
import time
from contextlib import suppress
from typing import List, Optional, Tuple

import cv2
import numpy as np
import torch
from ultralytics import YOLO

from butterfly_effects import ButterflyEffect
from energy_box_effects import EnergyBoxEffect
from hand_tracking import HandTracker, HandTrackingSummary, draw_hand_landmarks
from heart_effects import HeartEffect
from portal_effects import LPortalEffect

# Bảng màu BGR cho YOLO bounding boxes (tách biệt với màu Cyan/Xanh ngọc của Hand Skeleton)
COLOR_PALETTE = [
    (56, 56, 255),    # Đỏ cam
    (151, 157, 255),  # Hồng nhạt
    (31, 112, 255),   # Cam
    (29, 178, 255),   # Vàng cam
    (49, 210, 207),   # Vàng xanh
    (255, 56, 132),   # Tím hồng
    (255, 115, 100),  # Tím xanh
    (236, 24, 0),     # Xanh dương đậm
    (133, 0, 82),     # Tím đậm
    (255, 56, 203),   # Magenta
    (200, 149, 255),  # Hồng tím
    (199, 55, 255),   # Tím sáng
    (147, 69, 52),    # Xanh tím
    (52, 147, 26),    # Xanh lá đậm
]


def probability(value: str) -> float:
    number = float(value)
    if not 0.0 <= number <= 1.0:
        raise argparse.ArgumentTypeError("phải là số hữu hạn trong khoảng [0, 1]")
    return number


def nonnegative_int(value: str) -> int:
    number = int(value)
    if number < 0:
        raise argparse.ArgumentTypeError("phải là số nguyên không âm")
    return number


def positive_int(value: str) -> int:
    number = int(value)
    if number <= 0:
        raise argparse.ArgumentTypeError("phải là số nguyên dương")
    return number


def parse_args() -> argparse.Namespace:
    """Phân tích tham số dòng lệnh."""
    parser = argparse.ArgumentParser(
        description="AI Real-Time Camera Detection (YOLO + MediaPipe Hand Tracking) trên MacBook M1."
    )
    parser.add_argument(
        "--model",
        type=str,
        default="yolo11n.pt",
        help="Tên hoặc đường dẫn model YOLO nano (mặc định: yolo11n.pt)",
    )
    parser.add_argument(
        "--hand-model",
        type=str,
        default=None,
        help="Đường dẫn tệp Hand Landmarker có sẵn (mặc định: dùng hoặc tải model trong thư mục dự án)",
    )
    parser.add_argument(
        "--camera",
        type=nonnegative_int,
        default=0,
        help="Chỉ số webcam (mặc định: 0 cho FaceTime HD Camera trên MacBook)",
    )
    parser.add_argument(
        "--conf",
        type=probability,
        default=0.40,
        help="Ngưỡng độ tin cậy tối thiểu cho YOLO (mặc định: 0.40)",
    )
    parser.add_argument(
        "--iou",
        type=probability,
        default=0.45,
        help="Ngưỡng NMS IoU cho YOLO (mặc định: 0.45)",
    )
    parser.add_argument(
        "--imgsz",
        type=positive_int,
        default=640,
        help="Kích thước ảnh suy luận YOLO (mặc định: 640, giảm xuống 480 để tăng thêm FPS)",
    )
    parser.add_argument(
        "--width",
        type=positive_int,
        default=1280,
        help="Chiều rộng khung hình webcam (mặc định: 1280)",
    )
    parser.add_argument(
        "--height",
        type=positive_int,
        default=720,
        help="Chiều cao khung hình webcam (mặc định: 720)",
    )
    parser.add_argument(
        "--device",
        type=str,
        default="auto",
        choices=["auto", "mps", "cpu"],
        help="Thiết bị chạy YOLO: 'auto' (ưu tiên Apple MPS, fallback CPU), 'mps', hoặc 'cpu'",
    )
    parser.add_argument(
        "--no-mirror",
        action="store_true",
        help="Tắt chế độ lật gương (mirror) khung hình webcam",
    )
    return parser.parse_args()


def select_device(requested_device: str = "auto") -> str:
    """
    Chọn thiết bị tính toán tối ưu cho MacBook M1 (không dùng CUDA).
    Ưu tiên Apple MPS nếu khả dụng, ngược lại dùng CPU.
    """
    mps_available = (
        hasattr(torch.backends, "mps")
        and torch.backends.mps.is_built()
        and torch.backends.mps.is_available()
    )

    if requested_device == "mps":
        if mps_available:
            print("[INFO] Sử dụng thiết bị tăng tốc phần cứng: Apple MPS (Metal)")
            return "mps"
        print("[WARN] Apple MPS không khả dụng trên môi trường này. Tự động chuyển sang CPU.")
        return "cpu"

    if requested_device == "auto":
        if mps_available:
            print("[INFO] Đã phát hiện Apple Silicon GPU -> Kích hoạt tăng tốc Apple MPS.")
            return "mps"
        print("[INFO] Apple MPS không khả dụng -> Chạy trên CPU.")
        return "cpu"

    print("[INFO] Chạy suy luận trên thiết bị: CPU")
    return "cpu"


def load_yolo_model(model_name: str) -> Tuple[YOLO, str]:
    """
    Tải model YOLO nano. Nếu model mặc định yolo11n.pt gặp sự cố tải,
    tự động thử fallback sang yolov8n.pt.
    """
    print(f"[INFO] Đang tải model YOLO: {model_name} ...")
    try:
        model = YOLO(model_name)
        return model, model_name
    except Exception as exc:
        if model_name == "yolo11n.pt":
            fallback_name = "yolov8n.pt"
            print(
                f"[WARN] Không thể tải '{model_name}' ({exc}). "
                f"Đang chuyển sang model nano tương thích '{fallback_name}'..."
            )
            try:
                model = YOLO(fallback_name)
                return model, fallback_name
            except Exception as fallback_exc:
                raise RuntimeError(
                    f"Không thể tải model YOLO ('{model_name}' hoặc '{fallback_name}'): {fallback_exc}"
                ) from fallback_exc
        raise RuntimeError(f"Không thể tải model YOLO '{model_name}': {exc}") from exc


def open_webcam(camera_index: int, width: int, height: int) -> cv2.VideoCapture:
    """
    Mở webcam với cấu hình độ trễ thấp trên macOS.
    Xử lý lỗi rõ ràng nếu không truy cập được camera.
    """
    print(f"[INFO] Đang mở webcam (index={camera_index})...")

    backends = (cv2.CAP_AVFOUNDATION, cv2.CAP_ANY) if platform.system() == "Darwin" else (cv2.CAP_ANY,)
    for backend in backends:
        cap = cv2.VideoCapture(camera_index, backend)
        if cap.isOpened():
            break
        cap.release()
    else:
        raise RuntimeError(
            f"Không thể mở webcam (index={camera_index}).\n"
            "Hướng dẫn khắc phục trên macOS:\n"
            "  1. Vào System Settings (Cài đặt hệ thống) -> Privacy & Security -> Camera.\n"
            "  2. Bật quyền truy cập Camera cho Terminal / iTerm / VS Code / IDE đang chạy lệnh.\n"
            "  3. Kiểm tra xem có ứng dụng nào khác đang chiếm quyền độc quyền camera không.\n"
            "  4. Thử đổi chỉ số camera bằng tham số: python desktop/main.py --camera 1"
        )

    try:
        cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
        cap.set(cv2.CAP_PROP_FRAME_WIDTH, width)
        cap.set(cv2.CAP_PROP_FRAME_HEIGHT, height)
        for _ in range(15):
            ret, frame = cap.read()
            if ret and frame is not None and frame.size > 0:
                actual_h, actual_w = frame.shape[:2]
                print(f"[INFO] Webcam đã sẵn sàng! Độ phân giải: {actual_w}x{actual_h}")
                return cap
            time.sleep(0.05)
        raise RuntimeError(
            "Đã kết nối webcam nhưng không đọc được hình ảnh (frame rỗng).\n"
            "Vui lòng kiểm tra quyền truy cập Camera trong System Settings -> Privacy & Security -> Camera."
        )

    except BaseException:
        cap.release()
        raise


def get_class_color(cls_id: int) -> Tuple[int, int, int]:
    """Lấy màu BGR ổn định cho từng class ID của YOLO."""
    return COLOR_PALETTE[cls_id % len(COLOR_PALETTE)]


def draw_detections(
    frame: np.ndarray,
    result,
    class_names: dict,
) -> Tuple[int, List[Tuple[str, float]]]:
    """
    Vẽ bounding box, tên class và điểm confidence lên khung hình.
    Trả về (tổng_số_vật_thể, danh_sách_(tên_class, confidence)).
    """
    boxes = result.boxes
    if boxes is None or len(boxes) == 0:
        return 0, []

    h_img, w_img = frame.shape[:2]
    xyxy_arr = boxes.xyxy.cpu().numpy()
    conf_arr = boxes.conf.cpu().numpy()
    cls_arr = boxes.cls.cpu().numpy().astype(int)

    detected_items: List[Tuple[str, float]] = []

    for (x1, y1, x2, y2), conf, cls_id in zip(xyxy_arr, conf_arr, cls_arr):
        x1_i = max(0, min(w_img - 1, int(x1)))
        y1_i = max(0, min(h_img - 1, int(y1)))
        x2_i = max(0, min(w_img - 1, int(x2)))
        y2_i = max(0, min(h_img - 1, int(y2)))

        cls_name = class_names.get(cls_id, f"class_{cls_id}")
        conf_val = float(conf)
        detected_items.append((cls_name, conf_val))

        label = f"{cls_name} {conf_val:.2f}"
        color = get_class_color(cls_id)

        cv2.rectangle(frame, (x1_i, y1_i), (x2_i, y2_i), color, thickness=2)

        font = cv2.FONT_HERSHEY_SIMPLEX
        font_scale = 0.6
        font_thickness = 2
        (text_w, text_h), baseline = cv2.getTextSize(label, font, font_scale, font_thickness)

        label_y_top = y1_i - text_h - baseline - 8
        if label_y_top < 0:
            label_y_top = y1_i + 2
            label_y_bottom = label_y_top + text_h + baseline + 6
            text_org_y = label_y_top + text_h + 2
        else:
            label_y_bottom = y1_i
            text_org_y = y1_i - baseline - 4

        label_x_right = min(w_img - 1, x1_i + text_w + 10)

        cv2.rectangle(
            frame,
            (x1_i, label_y_top),
            (label_x_right, label_y_bottom),
            color,
            thickness=cv2.FILLED,
        )
        cv2.putText(
            frame,
            label,
            (x1_i + 5, text_org_y),
            font,
            font_scale,
            (255, 255, 255),
            font_thickness,
            lineType=cv2.LINE_AA,
        )

    return len(boxes), detected_items


def draw_hud(
    frame: np.ndarray,
    fps: float,
    total_objects: int,
    detected_items: List[Tuple[str, float]],
    hand_summary: Optional[HandTrackingSummary],
    yolo_enabled: bool,
    hand_tracking_enabled: bool,
    show_landmarks: bool,
    device: str,
    model_name: str,
    heart_effects_enabled: bool = True,
    energy_box_enabled: bool = True,
    portal_enabled: bool = True,
    butterfly_enabled: bool = True,
) -> None:
    """
    Hiển thị bảng thông tin HUD trực tiếp trên khung hình webcam gồm 3 phần:
    - OBJECT DETECTION
    - HAND TRACKING
    - SYSTEM
    """
    font = cv2.FONT_HERSHEY_SIMPLEX

    # Chuẩn bị các dòng hiển thị theo đúng cấu trúc yêu cầu
    # 1. OBJECT DETECTION
    obj_lines: List[str] = []
    if not yolo_enabled:
        obj_lines.append("- Disabled (Press O)")
    elif not detected_items:
        obj_lines.append("- None detected")
    else:
        # Hiển thị tối đa 4 vật thể có độ tin cậy cao nhất để tránh tràn màn hình
        sorted_items = sorted(detected_items, key=lambda x: x[1], reverse=True)
        for cls_name, conf_val in sorted_items[:4]:
            display_name = cls_name.capitalize()
            obj_lines.append(f"- {display_name}: {conf_val:.2f}")
        if len(sorted_items) > 4:
            obj_lines.append(f"- (+{len(sorted_items) - 4} more, Total: {total_objects})")
        else:
            obj_lines.append(f"- Total Objects: {total_objects}")

    # 2. HAND TRACKING
    if not hand_tracking_enabled:
        hand_lines = [
            "- Left Hand: OFF",
            "- Right Hand: OFF",
            "- Total Fingers: OFF",
        ]
    else:
        left_str = hand_summary.left_fingers if (hand_summary and hand_summary.left_fingers) else "Not detected"
        right_str = hand_summary.right_fingers if (hand_summary and hand_summary.right_fingers) else "Not detected"
        total_str = hand_summary.total_fingers if hand_summary else "0 fingers"

        hand_lines = [
            f"- Left Hand: {left_str}",
            f"- Right Hand: {right_str}",
        ]
        if hand_summary and hand_summary.unknown_hands:
            hand_lines.append("- Hand: Unknown")
        hand_lines.append(f"- Total Fingers: {total_str}")

    # 3. SYSTEM
    short_model = os.path.basename(model_name)
    sys_lines = [
        f"- FPS: {fps:.1f} ({device.upper()} | {short_model})",
        f"- YOLO: {'ON' if yolo_enabled else 'OFF'} | Hand: {'ON' if hand_tracking_enabled else 'OFF'} (Pts: {'ON' if show_landmarks else 'OFF'})",
        (
            f"- Hearts: {'ON' if heart_effects_enabled else 'OFF'} | "
            f"Cube: {'ON' if energy_box_enabled else 'OFF'} | "
            f"Portal: {'ON' if portal_enabled else 'OFF'} | "
            f"Butterfly: {'ON' if butterfly_enabled else 'OFF'}"
        ),
        "[Q]Quit [E] Hearts [G]Cube [P]Portal [B]Fly [H]Hand [O]YOLO [L]Pts",
    ]

    sections = (
        ("OBJECT DETECTION", (80, 180, 255), obj_lines),
        ("HAND TRACKING", (255, 225, 0), hand_lines),
        ("SYSTEM", (70, 255, 130), sys_lines[:-1]),
    )
    rows = []
    cursor_y = 24
    for title, color, lines in sections:
        rows.append((title, 12, cursor_y, 0.55, color, 2))
        cursor_y += 20
        for line in lines:
            rows.append((line, 16, cursor_y, 0.48, (235, 235, 235), 1))
            cursor_y += 20
        cursor_y += 8
    cursor_y -= 8
    rows.append((sys_lines[-1], 12, cursor_y, 0.36, (180, 220, 180), 1))

    height, width = frame.shape[:2]
    margin = min(12, min(height, width) // 30)
    panel_height = cursor_y + 12
    scale = min(1.0, (width - 2 * margin) / 395, (height - 2 * margin) / panel_height)
    if scale < 0.2:
        return

    panel = frame[margin:margin + round(panel_height * scale), margin:margin + round(395 * scale)]
    panel_h, panel_w = panel.shape[:2]
    background = np.full_like(panel, 18)
    cv2.addWeighted(panel, 0.32, background, 0.68, 0, panel)
    cv2.rectangle(panel, (0, 0), (panel_w - 1, panel_h - 1), (90, 220, 110), thickness=1)

    for text, x, y, font_scale, color, thickness in rows:
        x, y = round(x * scale), round(y * scale)
        font_scale *= scale
        thickness = max(1, round(thickness * scale))
        available = panel_w - x - max(2, round(8 * scale))
        text_width = cv2.getTextSize(text, font, font_scale, thickness)[0][0]
        if text_width > available:
            text = text[:max(0, len(text) * available // text_width)].rstrip()
            while text and cv2.getTextSize(text + "...", font, font_scale, thickness)[0][0] > available:
                text = text[:-1]
            text += "..."
        cv2.putText(panel, text, (x, y), font, font_scale, color, thickness, lineType=cv2.LINE_AA)


def is_window_open(window_name: str) -> bool:
    try:
        return cv2.getWindowProperty(window_name, cv2.WND_PROP_VISIBLE) >= 1
    except cv2.error as exc:
        if exc.code == cv2.Error.StsNullPtr:
            return False
        raise


def main() -> int:
    args = parse_args()
    mirror_webcam = not args.no_mirror

    print("=" * 64)
    print("  AI REAL-TIME CAMERA: YOLO + HAND TRACKING & FINGER COUNTING")
    print("=" * 64)

    # 1. Chọn thiết bị (Apple MPS hoặc CPU, không dùng CUDA)
    device = select_device(args.device)
    used_mps = device == "mps"

    # 2. Tải model YOLO nano
    try:
        model, loaded_model_name = load_yolo_model(args.model)
    except RuntimeError as err:
        print(f"\n[ERROR] {err}", file=sys.stderr)
        return 1

    # 3. Khởi tạo MediaPipe Hand Landmarker
    try:
        print("[INFO] Đang khởi tạo MediaPipe Hand Landmarker (tối đa 2 bàn tay, 21 landmarks)...")
        hand_tracker = HandTracker(
            model_path=args.hand_model,
            max_num_hands=2,
            is_mirrored=mirror_webcam,
        )
    except Exception as err:
        print(f"\n[ERROR] Không thể khởi tạo MediaPipe Hand Landmarker: {err}", file=sys.stderr)
        return 1

    window_name = (
        "AI Real-Time Camera Detection (Q: Quit | H: Hand | O: YOLO | L: Landmarks | E: Hearts | G: Cube | P: Portal | B: Butterfly)"
    )
    cap = None
    window_attempted = False
    quit_keys = (ord("q"), ord("Q"), 27)

    yolo_enabled = True
    hand_tracking_enabled = True
    show_landmarks = True
    heart_effect = HeartEffect()
    energy_box_effect = EnergyBoxEffect()
    portal_effect = LPortalEffect()
    butterfly_effect = ButterflyEffect()

    smoothed_fps = 0.0
    ema_alpha = 0.15
    consecutive_read_failures = 0

    try:
        # Dùng chung một luồng webcam cho cả YOLO và MediaPipe.
        cap = open_webcam(args.camera, args.width, args.height)
        window_attempted = True
        cv2.namedWindow(window_name, cv2.WINDOW_NORMAL)
        print(
            "[INFO] Đang chạy nhận diện thời gian thực.\n"
            "       Phím tắt: [Q] Thoát | [H] Hand | [O] YOLO | [L] Landmarks | [E] Hearts | [G] Cube | [P] Portal | [B] Butterfly"
        )
        start_time = prev_time = time.perf_counter()

        with torch.no_grad():
            while True:
                ret, frame = cap.read()
                if not ret or frame is None or frame.size == 0:
                    heart_effect.clear_gesture()
                    energy_box_effect.clear()
                    portal_effect.clear()
                    butterfly_effect.clear_gesture()
                    consecutive_read_failures += 1
                    if consecutive_read_failures > 30:
                        raise RuntimeError("Mất kết nối với webcam (không nhận được frame liên tiếp).")
                    if (cv2.waitKey(10) & 0xFF) in quit_keys or not is_window_open(window_name):
                        break
                    continue

                consecutive_read_failures = 0
                frame_time = time.perf_counter()

                # Lật gương khung hình webcam để thao tác tay tự nhiên
                if mirror_webcam:
                    frame = cv2.flip(frame, 1)

                # A. Chạy Hand Tracking & Finger Counting (nếu đang bật)
                hand_summary: Optional[HandTrackingSummary] = None
                if hand_tracking_enabled:
                    timestamp_ms = int((frame_time - start_time) * 1000)
                    hand_summary = hand_tracker.process_frame(frame, timestamp_ms=timestamp_ms)

                # B. Chạy suy luận YOLO Object Detection (nếu đang bật)
                total_objects = 0
                detected_items: List[Tuple[str, float]] = []
                if yolo_enabled:
                    try:
                        results = model.predict(
                            source=frame,
                            device=device,
                            conf=args.conf,
                            iou=args.iou,
                            imgsz=args.imgsz,
                            verbose=False,
                        )
                    except Exception as infer_exc:
                        if device == "mps":
                            print(
                                f"\n[WARN] Lỗi runtime trên Apple MPS ({infer_exc}). "
                                "Đang tự động chuyển sang CPU để tiếp tục..."
                            )
                            device = "cpu"
                            results = model.predict(
                                source=frame,
                                device=device,
                                conf=args.conf,
                                iou=args.iou,
                                imgsz=args.imgsz,
                                verbose=False,
                            )
                        else:
                            raise

                    if results and len(results) > 0:
                        total_objects, detected_items = draw_detections(
                            frame, results[0], model.names
                        )

                # C. Vẽ Hand Landmarks & Skeleton (sau YOLO box để đường xương bàn tay rõ nét)
                if hand_tracking_enabled and hand_summary is not None:
                    draw_hand_landmarks(frame, hand_summary, show_landmarks=show_landmarks)

                # D. Vẽ hiệu ứng AR theo thứ tự ưu tiên cử chỉ:
                #    1. Two-hand Rotating 3D Cube
                #    2. Two-hand Heart / 3. One-hand Finger-Heart
                #    4. One-hand L-Gesture Energy Portal
                #    5. One-hand Open-Palm Butterfly Magic
                active_hands = hand_summary.hands if hand_summary else ()
                energy_box_effect.render(frame, active_hands, frame_time)
                box_active = energy_box_effect.state in (
                    "energy_seed",
                    "opening",
                    "rotating_cube",
                    "collapsing",
                )
                if box_active:
                    heart_effect.clear_gesture()
                heart_effect.render(frame, () if box_active else active_hands, frame_time)
                portal_suppressed = box_active or (heart_effect._gesture is not None)
                portal_effect.render(frame, active_hands, frame_time, suppressed=portal_suppressed)
                portal_active = portal_effect.state in ("spark_seed", "stretching", "active_triangle", "retracting")
                butterfly_suppressed = portal_suppressed or portal_active
                butterfly_effect.render(frame, active_hands, frame_time, suppressed=butterfly_suppressed)

                # E. Tính toán FPS thực tế
                now = time.perf_counter()
                dt = max(now - prev_time, 1e-6)
                prev_time = now
                instant_fps = 1.0 / dt
                smoothed_fps = (
                    instant_fps
                    if smoothed_fps == 0.0
                    else (ema_alpha * instant_fps + (1.0 - ema_alpha) * smoothed_fps)
                )

                # F. Vẽ bảng thông tin HUD
                draw_hud(
                    frame=frame,
                    fps=smoothed_fps,
                    total_objects=total_objects,
                    detected_items=detected_items,
                    hand_summary=hand_summary,
                    yolo_enabled=yolo_enabled,
                    hand_tracking_enabled=hand_tracking_enabled,
                    show_landmarks=show_landmarks,
                    device=device,
                    model_name=loaded_model_name,
                    heart_effects_enabled=heart_effect.enabled,
                    energy_box_enabled=energy_box_effect.enabled,
                    portal_enabled=portal_effect.enabled,
                    butterfly_enabled=butterfly_effect.enabled,
                )

                # Hiển thị khung hình trực tiếp
                cv2.imshow(window_name, frame)

                # Xử lý phím tắt Q, H, O, L, E, G, P và B.
                key = cv2.waitKey(1) & 0xFF
                if key in quit_keys:
                    print("[INFO] Đã nhận lệnh thoát. Đang đóng ứng dụng...")
                    break
                elif key in (ord("h"), ord("H")):
                    hand_tracking_enabled = not hand_tracking_enabled
                    heart_effect.clear_gesture()
                    energy_box_effect.clear()
                    portal_effect.clear()
                    butterfly_effect.clear_gesture()
                    print(f"[INFO] Hand Tracking: {'ON' if hand_tracking_enabled else 'OFF'}")
                elif key in (ord("o"), ord("O")):
                    yolo_enabled = not yolo_enabled
                    print(f"[INFO] YOLO Object Detection: {'ON' if yolo_enabled else 'OFF'}")
                elif key in (ord("l"), ord("L")):
                    show_landmarks = not show_landmarks
                    print(f"[INFO] Landmark Visualization: {'ON' if show_landmarks else 'OFF'}")
                elif key in (ord("e"), ord("E")):
                    heart_effect.toggle()
                    print(f"[INFO] Heart Effects: {'ON' if heart_effect.enabled else 'OFF'}")
                elif key in (ord("g"), ord("G")):
                    energy_box_effect.toggle()
                    print(f"[INFO] 3D Energy Cube: {'ON' if energy_box_effect.enabled else 'OFF'}")
                elif key in (ord("p"), ord("P")):
                    portal_effect.toggle()
                    print(f"[INFO] L-Gesture Energy Portal: {'ON' if portal_effect.enabled else 'OFF'}")
                elif key in (ord("b"), ord("B")):
                    butterfly_effect.toggle()
                    print(f"[INFO] Butterfly Magic: {'ON' if butterfly_effect.enabled else 'OFF'}")

                # Kiểm tra nếu người dùng đóng cửa sổ bằng nút X
                if not is_window_open(window_name):
                    print("[INFO] Cửa sổ hiển thị đã đóng. Đang giải phóng tài nguyên...")
                    break

    except KeyboardInterrupt:
        print("\n[INFO] Đã nhận tín hiệu dừng (Ctrl+C). Đang đóng ứng dụng...")
    except (RuntimeError, cv2.error) as err:
        print(f"\n[ERROR] {err}", file=sys.stderr)
        return 1
    finally:
        if cap is not None:
            cap.release()
        hand_tracker.close()
        if window_attempted:
            with suppress(cv2.error):
                cv2.destroyAllWindows()
                cv2.waitKey(1)
        if used_mps and hasattr(torch, "mps") and hasattr(torch.mps, "empty_cache"):
            with suppress(RuntimeError):
                torch.mps.empty_cache()
        print("[INFO] Đã giải phóng webcam, HandLandmarker và đóng tất cả cửa sổ. Hoàn tất!")

    return 0


if __name__ == "__main__":
    sys.exit(main())
