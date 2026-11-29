import { useState } from 'react'
import { BookOpen } from 'lucide-react'
import { useVision } from '../VisionContext'
import { WorkspaceDialog } from './WorkspaceDialog'

interface Topic {
  id: string
  title: { en: string; vi: string }
  tag: string
  summary: { en: string; vi: string }
  formula: string
  note: { en: string; vi: string }
  diagram: 'pixels' | 'conv' | 'edges' | 'bbox' | 'iou' | 'nms' | 'yolo' | 'landmarks' | 'optical' | 'calibration' | 'neural'
}

const TOPICS: readonly Topic[] = [
  {
    id: 'pixels',
    title: { en: 'Pixels, Tensors & Image Representation', vi: 'Điểm ảnh, Tensor & Biểu diễn ảnh' },
    tag: '01 · FOUNDATIONS',
    summary: {
      en: 'Digital images are sampled into discrete grids I(x, y, c). RGB tensors store H × W × 3 channels normalized to [0, 1] before neural inference.',
      vi: 'Ảnh số là lưới rời rạc I(x, y, c). Tensor RGB có kích thước H × W × 3, thường chuẩn hóa về [0, 1] trước khi đưa vào mô hình.',
    },
    formula: 'I ∈ ℝ^(H × W × C),   I_norm(x,y) = I(x,y) / 255.0',
    note: {
      en: 'Aspect ratio normalization keeps spatial proportions intact during resize.',
      vi: 'Giữ đúng tỷ lệ khung hình giúp không làm méo hình học vật thể khi thu nhỏ.',
    },
    diagram: 'pixels',
  },
  {
    id: 'conv',
    title: { en: 'Convolution & Feature Extraction', vi: 'Tích chập & Trích xuất đặc trưng' },
    tag: '02 · SPATIAL FILTERING',
    summary: {
      en: 'Learnable kernels K slide across spatial coordinates to extract local gradients, textures, and semantic motifs hierarchically.',
      vi: 'Bộ lọc K trượt trên không gian ảnh để trích xuất biên, vân bề mặt và đặc trưng ngữ nghĩa theo từng tầng.',
    },
    formula: '(I * K)(x, y) = Σ_i Σ_j I(x + i, y + j) · K(i, j)',
    note: {
      en: 'Early layers respond to oriented edges; deeper layers compose object parts.',
      vi: 'Các tầng đầu nhận biết cạnh và góc; tầng sâu kết hợp thành bộ phận vật thể.',
    },
    diagram: 'conv',
  },
  {
    id: 'edges',
    title: { en: 'Edges & Corner Detection', vi: 'Phát hiện cạnh & Góc' },
    tag: '03 · CLASSICAL CV',
    summary: {
      en: 'Directional Sobel derivatives estimate gradient magnitude and angle; Harris corner response highlights regions changing intensity along two orthogonal axes.',
      vi: 'Đạo hàm Sobel ước lượng độ lớn và hướng gradient; góc Harris xuất hiện nơi cường độ sáng biến thiên mạnh theo hai hướng vuông góc.',
    },
    formula: '‖∇I‖ = √(G_x² + G_y²),   θ = atan2(G_y, G_x)',
    note: {
      en: 'Clean corner features remain crucial for checkerboard camera calibration.',
      vi: 'Đặc trưng góc sắc nét là nền tảng cho hiệu chuẩn camera bằng bàn cờ.',
    },
    diagram: 'edges',
  },
  {
    id: 'bbox',
    title: { en: 'Object Detection & Bounding Boxes', vi: 'Nhận diện vật thể & Bounding Box' },
    tag: '04 · LOCALIZATION',
    summary: {
      en: 'Detectors jointly predict class confidence p(c) and 2D box coordinates [x_c, y_c, w, h] normalized relative to frame dimensions.',
      vi: 'Mô hình nhận diện dự đoán đồng thời xác suất lớp p(c) và tọa độ hộp [x_c, y_c, w, h] chuẩn hóa theo kích thước ảnh.',
    },
    formula: 'b = (x_min, y_min, x_max, y_max) ↔ (x_c, y_c, w, h)',
    note: {
      en: '3D bounding boxes extend representation to 8 projected world vertices plus orientation.',
      vi: 'Bounding box 3D mở rộng thành 8 đỉnh không gian kèm góc quay yaw/pitch/roll.',
    },
    diagram: 'bbox',
  },
  {
    id: 'iou',
    title: { en: 'IoU — Intersection over Union', vi: 'IoU — Giao trên Hợp' },
    tag: '05 · METRICS',
    summary: {
      en: 'IoU measures spatial overlap accuracy between a predicted box B_p and ground-truth annotation B_gt in the range [0, 1].',
      vi: 'IoU đo độ trùng khớp không gian giữa khung dự đoán B_p và nhãn thực tế B_gt trong đoạn [0, 1].',
    },
    formula: 'IoU = Area(B_p ∩ B_gt) / Area(B_p ∪ B_gt)',
    note: {
      en: 'Typical evaluation thresholds start at IoU >= 0.50 (mAP@50) up to 0.95.',
      vi: 'Ngưỡng đánh giá chuẩn thường bắt đầu từ IoU >= 0.50 đến 0.95.',
    },
    diagram: 'iou',
  },
  {
    id: 'nms',
    title: { en: 'Non-Maximum Suppression (NMS)', vi: 'Khử trùng lặp Non-Maximum Suppression' },
    tag: '06 · POST-PROCESSING',
    summary: {
      en: 'NMS removes duplicate overlapping proposals for the same object by retaining highest-confidence boxes and suppressing neighbors above an IoU threshold.',
      vi: 'NMS loại bỏ các hộp dự đoán chồng lấn cùng một vật thể bằng cách giữ hộp điểm cao nhất và loại bỏ các hộp có IoU vượt ngưỡng.',
    },
    formula: 'suppress(B_i) if IoU(B_best, B_i) > τ_nms',
    note: {
      en: 'Lower τ_nms reduces duplicates cleanly when tuning crowded camera scenes.',
      vi: 'Giảm τ_nms giúp hạn chế khung chồng chéo trong cảnh đông vật thể.',
    },
    diagram: 'nms',
  },
  {
    id: 'yolo',
    title: { en: 'YOLO — Real-Time Detection Overview', vi: 'Tổng quan YOLO nhận diện thời gian thực' },
    tag: '07 · ARCHITECTURE',
    summary: {
      en: 'Single-stage detectors like YOLO11 predict dense multi-scale feature maps in a single forward pass for low-latency real-time video.',
      vi: 'Bộ nhận diện một giai đoạn như YOLO11 dự đoán trực tiếp trên bản đồ đặc trưng đa tỷ lệ trong một lượt truyền thẳng để đạt độ trễ thấp.',
    },
    formula: 'Backbone (CSP) → Neck (FPN/PAN) → Decoupled Head',
    note: {
      en: 'Paired with MediaPipe HandLandmarker in this repository Python pipeline (yolo11n).',
      vi: 'Được kết hợp cùng MediaPipe HandLandmarker trong pipeline Python của repo (yolo11n).',
    },
    diagram: 'yolo',
  },
  {
    id: 'landmarks',
    title: { en: 'Hand Landmarks & Pose Estimation', vi: 'Điểm mốc bàn tay & Ước lượng tư thế' },
    tag: '08 · KINEMATICS',
    summary: {
      en: 'MediaPipe HandLandmarker estimates 21 anatomical 3D joints per hand (wrist, MCP, PIP, DIP, tip) from cropped hand ROIs.',
      vi: 'MediaPipe HandLandmarker xác định 21 khớp 3D trên mỗi bàn tay (cổ tay và các đốt ngón) từ vùng quan tâm ROI.',
    },
    formula: 'L = { (x_k, y_k, z_k) }_{k=0..20}',
    note: {
      en: 'Relative fingertip-to-PIP distances let us infer finger counts and AR gestures robustly.',
      vi: 'So sánh khoảng cách đầu ngón và khớp PIP giúp đếm ngón và kích hoạt hiệu ứng AR ổn định.',
    },
    diagram: 'landmarks',
  },
  {
    id: 'optical',
    title: { en: 'Optical Flow & Motion Tracking', vi: 'Optical Flow & Theo dõi chuyển động' },
    tag: '09 · TEMPORAL CV',
    summary: {
      en: 'Optical flow estimates apparent 2D displacement vectors (u, v) between frames assuming short-term brightness constancy.',
      vi: 'Optical Flow ước lượng vector dịch chuyển (u, v) giữa các khung hình liên tiếp dựa trên giả định bảo toàn độ sáng.',
    },
    formula: 'I_x · u + I_y · v + I_t = 0',
    note: {
      en: 'Temporal EMA smoothing keeps AR hand trails steady without high-frequency jitter.',
      vi: 'Bộ lọc làm mượt EMA theo thời gian giúp hiệu ứng AR bám tay ổn định, ít rung.',
    },
    diagram: 'optical',
  },
  {
    id: 'calibration',
    title: { en: 'Camera Calibration & Intrinsics', vi: 'Hiệu chuẩn Camera & Tham số nội tại' },
    tag: '10 · GEOMETRY',
    summary: {
      en: 'Pinhole projection maps 3D camera coordinates to 2D image pixels via focal lengths (f_x, f_y), principal point (c_x, c_y), and radial distortion.',
      vi: 'Mô hình lỗ kim ánh xạ điểm 3D vào pixel 2D thông qua tiêu cự (f_x, f_y), tâm quang học (c_x, c_y) và méo thấu kính.',
    },
    formula: 'K = [[f_x, 0, c_x], [0, f_y, c_y], [0, 0, 1]]',
    note: {
      en: 'Multi-angle checkerboard captures let calibration pipelines solve intrinsics and distortion accurately.',
      vi: 'Thu nhiều góc bàn cờ chuẩn giúp bài toán hiệu chuẩn giải chính xác tiêu cự và méo thấu kính.',
    },
    diagram: 'calibration',
  },
  {
    id: 'neural',
    title: { en: 'Neural Networks & Gradient Descent', vi: 'Mạng nơ-ron & Hạ gradient' },
    tag: '11 · OPTIMIZATION',
    summary: {
      en: 'Model weights θ update iteratively against loss gradients ∇_θ L via backpropagation to minimize classification and localization error.',
      vi: 'Trọng số θ được cập nhật lặp đi lặp lại theo hướng ngược gradient của hàm mất mát qua lan truyền ngược.',
    },
    formula: 'θ_{t+1} = θ_t - η · ∇_θ L(θ_t)',
    note: {
      en: 'Quantized runtime graphs let edge devices run computer vision smoothly.',
      vi: 'Tối ưu và lượng tử hóa mô hình giúp thị giác máy tính chạy mượt trên thiết bị biên.',
    },
    diagram: 'neural',
  },
]

function TopicDiagram({ kind }: { kind: Topic['diagram'] }) {
  return (
    <svg viewBox="0 0 320 110" width="100%" height="110" aria-hidden="true" style={{ borderRadius: 8, background: '#171310' }}>
      {kind === 'pixels' && (
        <>
          {[0, 1, 2, 3].map(r => [0, 1, 2, 3].map(c => (
            <rect
              key={`${r}-${c}`}
              x={38 + c * 22}
              y={18 + r * 19}
              width={20}
              height={17}
              rx={2}
              fill={['#594438', '#A68A64', '#D8C3A5', '#87947D'][(r + c) % 4]}
            />
          )))}
          <text x={156} y={48} fill="#F5F0E6" fontSize="11" fontFamily="monospace">Tensor [H × W × 3]</text>
          <text x={156} y={66} fill="#A68A64" fontSize="10" fontFamily="monospace">0..255 → [0.0, 1.0]</text>
        </>
      )}
      {kind === 'conv' && (
        <>
          <rect x={28} y={20} width={70} height={70} fill="none" stroke="#A68A64" strokeWidth="1.5" />
          <rect x={44} y={32} width={34} height={34} fill="rgb(135 148 125 / 0.28)" stroke="#87947D" />
          <line x1={82} y1={49} x2={152} y2={49} stroke="#D8C3A5" strokeDasharray="3 3" />
          <rect x={158} y={28} width={54} height={54} fill="rgb(166 138 100 / 0.25)" stroke="#F5F0E6" />
          <text x={225} y={56} fill="#D8C3A5" fontSize="10" fontFamily="monospace">Feature Map</text>
        </>
      )}
      {kind === 'edges' && (
        <>
          <rect x={42} y={24} width={72} height={62} fill="none" stroke="#D8C3A5" strokeWidth="2" />
          <circle cx={42} cy={24} r={5} fill="#87947D" />
          <circle cx={114} cy={24} r={5} fill="#87947D" />
          <circle cx={114} cy={86} r={5} fill="#87947D" />
          <text x={142} y={50} fill="#F5F0E6" fontSize="10" fontFamily="monospace">∇x, ∇y corners</text>
          <text x={142} y={68} fill="#A68A64" fontSize="10" fontFamily="monospace">min eigenvalue λ &gt; τ</text>
        </>
      )}
      {(kind === 'bbox' || kind === 'yolo') && (
        <>
          <rect x={36} y={22} width={96} height={66} fill="none" stroke="#87947D" strokeWidth="1.8" strokeDasharray="4 2" />
          <rect x={36} y={12} width={74} height={14} fill="#87947D" rx={2} />
          <text x={42} y={22} fill="#181411" fontSize="9" fontFamily="monospace">object 0.94</text>
          <text x={150} y={48} fill="#F5F0E6" fontSize="10" fontFamily="monospace">[xc, yc, w, h]</text>
          <text x={150} y={66} fill="#A68A64" fontSize="10" fontFamily="monospace">class + conf score</text>
        </>
      )}
      {(kind === 'iou' || kind === 'nms') && (
        <>
          <rect x={46} y={24} width={68} height={52} fill="rgb(216 195 165 / 0.14)" stroke="#D8C3A5" strokeWidth="1.5" />
          <rect x={76} y={38} width={68} height={52} fill="rgb(135 148 125 / 0.22)" stroke="#87947D" strokeWidth="1.5" />
          <text x={165} y={48} fill="#F5F0E6" fontSize="10" fontFamily="monospace">Overlap ∩ / Union ∪</text>
          <text x={165} y={66} fill="#A68A64" fontSize="10" fontFamily="monospace">Keep highest p(c)</text>
        </>
      )}
      {kind === 'landmarks' && (
        <>
          {[[75, 86], [70, 56], [56, 34], [75, 22], [92, 28], [105, 44]].map(([x, y], i, arr) => (
            <g key={i}>
              {i > 0 && <line x1={arr[0][0]} y1={arr[0][1]} x2={x} y2={y} stroke="#A68A64" strokeWidth="1.5" />}
              <circle cx={x} cy={y} r={3.5} fill={i === 0 ? '#D8C3A5' : '#87947D'} />
            </g>
          ))}
          <text x={144} y={48} fill="#F5F0E6" fontSize="10" fontFamily="monospace">21 landmarks (x,y,z)</text>
          <text x={144} y={66} fill="#A68A64" fontSize="10" fontFamily="monospace">hand kinematic graph</text>
        </>
      )}
      {kind === 'optical' && (
        <>
          {[0, 1, 2].map(r => [0, 1, 2, 3].map(c => (
            <g key={`${r}-${c}`}>
              <circle cx={42 + c * 28} cy={28 + r * 26} r={2} fill="#A68A64" />
              <line x1={42 + c * 28} y1={28 + r * 26} x2={56 + c * 28} y2={20 + r * 26} stroke="#87947D" strokeWidth="1.6" />
            </g>
          )))}
          <text x={166} y={54} fill="#F5F0E6" fontSize="10" fontFamily="monospace">Motion field (u, v)</text>
        </>
      )}
      {kind === 'calibration' && (
        <>
          {[0, 1, 2, 3].map(r => [0, 1, 2, 3, 4].map(c => (
            <rect
              key={`${r}-${c}`}
              x={38 + c * 16}
              y={22 + r * 16}
              width={16}
              height={16}
              fill={(r + c) % 2 === 0 ? '#E8DEC9' : '#3B3029'}
            />
          )))}
          <text x={142} y={48} fill="#F5F0E6" fontSize="10" fontFamily="monospace">Intrinsics K (fx, fy, cx, cy)</text>
          <text x={142} y={66} fill="#A68A64" fontSize="10" fontFamily="monospace">Distortion k1, k2, p1, p2</text>
        </>
      )}
      {kind === 'neural' && (
        <>
          {[28, 55, 82].map(y1 => [38, 72].map(y2 => (
            <line key={`${y1}-${y2}`} x1={62} y1={y1} x2={122} y2={y2} stroke="#594438" strokeWidth="1.3" />
          )))}
          {[28, 55, 82].map(y => <circle key={`a-${y}`} cx={62} cy={y} r={5} fill="#D8C3A5" />)}
          {[38, 72].map(y => <circle key={`b-${y}`} cx={122} cy={y} r={6} fill="#87947D" />)}
          <text x={152} y={48} fill="#F5F0E6" fontSize="10" fontFamily="monospace">Forward y = f(x; θ)</text>
          <text x={152} y={66} fill="#A68A64" fontSize="10" fontFamily="monospace">Backprop −η∇L</text>
        </>
      )}
    </svg>
  )
}

export default function CVLibraryModal() {
  const { lang } = useVision()
  const vi = lang === 'vi'
  const [selectedId, setSelectedId] = useState(TOPICS[0].id)
  const active = TOPICS.find(t => t.id === selectedId) ?? TOPICS[0]

  return (
    <WorkspaceDialog
      slug="bookshelf / cv_library"
      title={vi ? 'Thư viện Thị giác Máy tính' : 'Computer Vision Library'}
      subtitle={vi ? '11 chủ đề cốt lõi từ kệ sách & bảng pegboard' : '11 core study modules curated on the desk bookshelf'}
      wide
    >
      <div className="ws-split">
        <nav className="ws-nav-list" aria-label={vi ? 'Danh sách chủ đề' : 'Study topics'}>
          {TOPICS.map((topic, idx) => (
            <button
              key={topic.id}
              type="button"
              className="ws-nav-item"
              aria-current={topic.id === active.id ? 'true' : undefined}
              onClick={() => setSelectedId(topic.id)}
            >
              {String(idx + 1).padStart(2, '0')} · {topic.title[lang]}
            </button>
          ))}
        </nav>

        <article className="ws-card">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span className="ws-path">{active.tag}</span>
            <BookOpen size={15} color="#A68A64" aria-hidden="true" />
          </div>
          <h3>{active.title[lang]}</h3>
          <p className="ws-muted" style={{ margin: 0, color: '#F5F0E6', opacity: 0.92 }}>
            {active.summary[lang]}
          </p>
          <TopicDiagram kind={active.diagram} />
          <div className="ws-formula">{active.formula}</div>
          <p className="ws-note">{active.note[lang]}</p>
        </article>
      </div>
    </WorkspaceDialog>
  )
}
