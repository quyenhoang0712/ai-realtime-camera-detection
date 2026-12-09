# AI Real-Time Camera Detection — YOLO + Hand Tracking & Finger Counting

Ứng dụng Computer Vision nhận diện vật thể kết hợp theo dõi bàn tay (21 landmarks) và đếm số ngón tay (0–5 mỗi bàn tay) theo thời gian thực trên **MacBook Apple Silicon M1 (RAM 8 GB)** sử dụng **Ultralytics YOLO (`yolo11n`)**, **MediaPipe Hand Landmarker**, **OpenCV** và **PyTorch (Apple MPS)**.

---

## Chạy SoftLab trên macOS ARM64

Cần Node.js 24 và PostgreSQL 16 native. Cài một lần từ thư mục gốc:

```sh
brew install postgresql@16
npm ci
npm ci --prefix web
```

Chạy `npm run dev`, mở `http://127.0.0.1:5173` và nhấn Ctrl+C để dừng frontend, API và PostgreSQL của SoftLab. PIP ML chạy trong trình duyệt và lưu Learning Memory bằng IndexedDB. Ứng dụng desktop Python tiếp tục dùng virtual environment riêng. Xem hướng dẫn tài khoản Admin, thư mục dữ liệu và sao lưu trong [tài liệu quản trị](docs/admin/README.md).

## Tính năng chính

1. **YOLO Object Detection thời gian thực**:
   - Mặc định sử dụng `yolo11n.pt` (fallback tự động sang `yolov8n.pt`).
   - Tăng tốc phần cứng qua **Apple MPS (Metal)** trên chip M1, tự động fallback về **CPU**.
   - Vẽ **Bounding Box**, **Class Name** (`person`, `cell phone`, `bottle`, `laptop`, ...) và **Confidence Score**.
2. **MediaPipe Hand Tracking & Finger Counting (0–5 ngón/bàn tay)**:
   - Chạy đồng thời trên **cùng một luồng webcam** với YOLO (không mở camera 2 lần).
   - Phát hiện tối đa **2 bàn tay** cùng lúc, theo dõi và vẽ **21 landmarks** + khung xương (**Hand Skeleton**) với bảng màu Cyan/Xanh ngọc tách biệt khỏi màu Bounding Box của YOLO.
   - Phân biệt **Left Hand** và **Right Hand** chính xác trên cả khung hình webcam lật gương (mirrored) và không lật gương (`--no-mirror`).
   - Đếm số ngón tay đang giơ (`thumb`, `index`, `middle`, `ring`, `pinky`) từ `0` đến `5` dựa trên **góc khớp (joint angles)** và **hình học tương đối của lòng bàn tay**, kết hợp bộ lọc **Temporal Smoothing (Majority Vote)** chống nhấp nháy.
   - Hiển thị `Unknown` khi độ tin cậy thấp hoặc bàn tay bị khuất/ngoài vùng nhận diện rõ ràng.
3. **Bảng thông tin HUD trực quan**:
   - **OBJECT DETECTION**: Danh sách vật thể kèm độ tin cậy và tổng số vật thể.
   - **HAND TRACKING**: Số ngón của từng tay và tổng số ngón. Hai bàn tay cùng nhãn được hiển thị trên cùng một dòng với số đếm riêng.
   - **SYSTEM**: Hiển thị FPS và trạng thái YOLO, Hand Tracking, Landmarks, Heart Effects, 3D Energy Cube, L-Gesture Portal, Butterfly Magic.
4. **Phím tắt điều khiển trực tiếp**:
   - **`Q`** (hoặc `ESC`): Thoát ứng dụng và giải phóng camera an toàn.
   - **`H`**: Bật / Tắt Hand Tracking (`MediaPipe`).
   - **`O`**: Bật / Tắt Object Detection (`YOLO`).
   - **`L`**: Bật / Tắt hiển thị 21 điểm Landmarks và đường nối xương bàn tay.
   - **`E`**: Bật / Tắt hiệu ứng trái tim AR. Hiệu ứng được bật khi khởi động.
   - **`G`**: Bật / Tắt hiệu ứng khối lập phương năng lượng 3D (**Two-Hand Rotating 3D Energy Cube**).
   - **`P`**: Bật / Tắt hiệu ứng cổng năng lượng chữ L (**L-Gesture Energy Effect**).
   - **`B`**: Bật / Tắt hiệu ứng đàn bướm phát sáng (**Butterfly Magic Effect 🦋**).
5. **Hiệu ứng trái tim AR**:
   - 🫰 Bắt chéo phần đầu ngón cái và ngón trỏ, khum ba ngón còn lại. Giữ tay trong khung hình khoảng **0,4 giây**.
   - 🫶 Chụm hai đầu ngón trỏ ở phía trên và hai đầu ngón cái ở phía dưới, để hai bàn tay tạo thành một trái tim.
   - Mỗi lần nhận diện, 8–15 trái tim hồng và đỏ bay lên từ đầu ngón tay rồi mờ dần. Giữ nguyên cử chỉ để phát thêm từng cụm nhỏ. Hiệu ứng chạy cục bộ và dùng luồng Hand Tracking hiện có. Bật Hand Tracking bằng `H` để nhận diện cử chỉ.
6. **Hiệu ứng Two-Hand Rotating 3D Energy Cube 🧊**:
   - Đưa **hai bàn tay mở** lại gần nhau để khởi tạo hạt mầm năng lượng (`energy_seed`) ở giữa hai lòng bàn tay.
   - Kéo giãn hai bàn tay ra hai bên để biến hạt mầm thành một **khối lập phương 3D ba chiều (3D Holographic Cube)** với 8 đỉnh, 12 cạnh phát sáng phân lớp theo chiều sâu và 6 mặt kính bán trong suốt làm mờ nhẹ vùng nền phía sau.
   - Khối lập phương tự động co giãn kích thước theo khoảng cách hai tay, giữ tâm ở trung điểm hai lòng bàn tay và xoay liên tục quanh trục X (`12°/s`) và trục Y (`20°/s`) theo phép chiếu phối cảnh 3D.
   - Khi **đưa hai bàn tay lại gần nhau**, khối lập phương thu nhỏ mượt mà, nén thành quả cầu năng lượng (`collapsing`) rồi phát nổ sóng xung kích kèm tia lửa (`burst`) trước khi tắt để có thể mở lại.
7. **Hiệu ứng Dynamic Stretching Right-Triangle Energy String 📐⚡**:
   - Hoạt động xuyên suốt toàn bộ quá trình **mở và khép ngón cái + ngón trỏ** (khi 3 ngón giữa, áp út, út gập) theo máy trạng thái 6 pha (`idle -> spark_seed -> stretching -> active_triangle -> retracting -> fade_out`):
     - **`spark_seed`**: Khi ngón cái và ngón trỏ còn khép gần nhau, một hạt mầm điện (`electric seed`) lấp lánh tia hồ quang xuất hiện ngay tại hõm góc chữ L.
     - **`stretching`**: Khi người dùng mở dần ngón cái và ngón trỏ ra, hai sợi dây năng lượng điện kéo giãn liên tục dọc theo hướng ngón trỏ và ngón cái, đồng thời cạnh huyền phóng nối từ hai đầu ngón tay để khép kín tam giác.
     - **`active_triangle`**: Khi mở thành hình chữ L hoàn chỉnh, màng năng lượng **tam giác vuông** căng đầy giữa hõm góc L và hai đầu ngón tay với dòng điện chạy dọc 3 cạnh, 3 đỉnh phát sáng và phần bên trong làm mờ sương khói bán trong suốt (**soft blur interior**).
     - **`retracting` & `fade_out`**: Khi khép ngón cái và ngón trỏ lại gần nhau, tam giác tự co rút liên tục dọc theo hai ngón tay, thu về điểm tia lửa ở góc chữ L rồi mờ dần.
8. **Hiệu ứng Butterfly Magic 🦋**:
   - Đưa **một bàn tay xòe mở** (`>= 4` ngón tay duỗi mở tự nhiên) lên trước camera và giữ ổn định khoảng **0,35 giây**.
   - Một điểm sáng năng lượng xuất hiện ở lòng bàn tay, giải phóng đợt đầu **3–5 chú bướm phát sáng** (cyan, xanh lam, tím thạch anh, hồng tím, trắng ánh trăng) rồi tiếp tục phát nhẹ từng chú bướm khi còn giữ tay.
   - Đàn bướm vỗ cánh 3D mượt mà, bay xoắn nhẹ quanh bàn tay rồi lượn lên cao kèm vệt bụi sao lấp lánh sau cánh, đồng thời bay lượn bám theo hướng di chuyển của bàn tay với độ trễ tự nhiên. Khi hạ tay hoặc đổi sang cử chỉ có độ ưu tiên cao hơn, đàn bướm tự tan thành các hạt sao sáng và mờ dần.

---

## Cấu trúc thư mục

```text
ai-realtime-camera-detection/
├── desktop/                          # Ứng dụng Computer Vision Desktop (Python)
│   ├── main.py                       # Entrypoint (Webcam stream + YOLO + Hand Tracking + AR Effects + HUD)
│   ├── hand_tracking.py              # Module MediaPipe Hand Landmarker, tính góc khớp & đếm ngón tay
│   ├── heart_effects.py              # Nhận diện cử chỉ trái tim và vẽ hiệu ứng AR
│   ├── energy_box_effects.py         # Hiệu ứng khối lập phương 3D hai tay (Two-Hand Rotating 3D Energy Cube)
│   ├── portal_effects.py             # Hiệu ứng màng năng lượng chữ L (Dynamic Stretching Right-Triangle)
│   ├── butterfly_effects.py          # Hiệu ứng đàn bướm phát sáng (Butterfly Magic AR Effect)
│   ├── repair_mediapipe_metadata.py  # Sửa nhãn nền tảng trong wheel MediaPipe 0.10.31
│   └── requirements.txt              # Danh sách thư viện Python
├── hand_landmarker.task              # Trọng số model MediaPipe Hand Landmarker (float16, dùng chung cho desktop & web)
├── tests/python/                     # Bộ kiểm thử Python (unittest)
│   ├── _paths.py                     # Cấu hình sys.path tới desktop/ và tests/python/
│   ├── test_hand_tracking.py         # Unit tests & integration tests cho logic đếm ngón tay
│   ├── test_heart_effects.py         # Kiểm thử nhận diện và hiệu ứng trái tim AR
│   ├── test_energy_box_effects.py    # Kiểm thử khối lập phương 3D, phép chiếu phối cảnh & Orb Burst
│   ├── test_portal_effects.py        # Kiểm thử nhận diện chữ L & màng tam giác vuông 6 trạng thái
│   ├── test_butterfly_effects.py     # Kiểm thử nhận diện bàn tay mở, sprite cánh bướm 3D & đàn bướm
│   └── test_main.py                  # Kiểm thử tham số, HUD và giải phóng webcam
├── web/                          # Frontend Softlab (React, Vite, Three.js 3D Workspace, Terminal & Admin UI)
├── api/                          # Vercel Node.js serverless endpoints (/api/admin/*, /api/analytics/*, /api/site/*)
├── server/                       # Backend handlers, analytics validation, reports & control persistence
├── supabase/migrations/          # SQL migrations cho schema private softlab & RLS
├── scripts/                      # Scripts khởi chạy môi trường local (PostgreSQL native + Node API + Vite)
├── docs/
│   ├── admin/                    # Tài liệu Admin, Analytics & Verification
│   └── deployment/               # Hướng dẫn triển khai Production
├── artifacts/                    # Ảnh kiểm chứng UI (admin-v1/, workspace-v3/)
└── README.md                     # Tài liệu hướng dẫn & mục lục chính
```

---

## Mục lục tài liệu (Documentation Index)

- **Admin & Terminal Control**: [`docs/admin/README.md`](docs/admin/README.md) — Kiến trúc phân quyền, cài đặt local/Supabase, API và quản trị qua Terminal.
- **Analytics & Privacy**: [`docs/admin/analytics.md`](docs/admin/analytics.md) — Cơ chế opt-in, danh sách event cho phép và giải thích 13 màn hình báo cáo.
- **Admin Verification**: [`docs/admin/verification.md`](docs/admin/verification.md) — Kết quả kiểm thử cô lập và đo kích thước bundle.
- **Deployment Guide**: [`docs/deployment/DEPLOYMENT_GUIDE.md`](docs/deployment/DEPLOYMENT_GUIDE.md) — Triển khai Vercel + Supabase, biến môi trường và checklist trước khi mở production.
- **Visual Artifacts**: [`artifacts/admin-v1/`](artifacts/admin-v1/) & [`artifacts/workspace-v3/`](artifacts/workspace-v3/) — Ảnh chụp kiểm chứng giao diện Admin V1 và Workspace V3.

---

## Hướng dẫn chạy ứng dụng

### 1. Chạy ứng dụng trực tiếp (Môi trường ảo `.venv` đã cài sẵn)

```bash
cd "/Users/jarvisvrs1/AI Real-Time Camera Detection"
./.venv/bin/python desktop/main.py
```

Nếu cài mới trên Mac Apple Silicon với macOS 15 trở lên, mở thư mục dự án rồi tạo môi trường bằng Python 3.12.

```bash
python3.12 -m venv .venv
./.venv/bin/python -m pip install -r desktop/requirements.txt
./.venv/bin/python desktop/repair_mediapipe_metadata.py
./.venv/bin/python -m pip check
./.venv/bin/python desktop/main.py
```

Lần chạy đầu có thể cần mạng để tải trọng số YOLO. Trên macOS, cấp quyền Camera cho ứng dụng đang chạy lệnh nếu hệ thống yêu cầu.

MediaPipe 0.10.31 dùng chung OpenCV với Ultralytics. Wheel chính thức có thư viện ARM64 nhưng ghi sai nhãn nền tảng. Lệnh sửa metadata cập nhật nhãn và checksum trong `.venv`. [MediaPipe #6196](https://github.com/google-ai-edge/mediapipe/issues/6196)

### 2. Các tùy chọn dòng lệnh (CLI Options)

```bash
# Giảm kích thước ảnh suy luận YOLO xuống 480 để tăng thêm FPS trên M1 8GB RAM
./.venv/bin/python desktop/main.py --imgsz 480

# Tắt chế độ lật gương (mirror) webcam
./.venv/bin/python desktop/main.py --no-mirror

# Thay đổi ngưỡng confidence của YOLO (mặc định 0.40)
./.venv/bin/python desktop/main.py --conf 0.50

# Đổi chỉ số camera
./.venv/bin/python desktop/main.py --camera 1

# Dùng tệp Hand Landmarker đã có
./.venv/bin/python desktop/main.py --hand-model /duong-dan/hand_landmarker.task
```

### 3. Chạy bộ kiểm thử tự động (Unit Tests & Web Build)

```bash
# Python tests (chạy từ gốc repo)
./.venv/bin/python -m unittest discover -s tests/python -v

# Frontend unit tests & production build
npm test --prefix web
npm run build --prefix web
```
