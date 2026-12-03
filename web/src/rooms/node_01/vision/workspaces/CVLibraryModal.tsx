import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, ChevronDown, List } from 'lucide-react'
import { useVision } from '../VisionContext'
import { WorkspaceDialog } from './WorkspaceDialog'

type CategoryId =
  | 'foundations'
  | 'image_processing'
  | 'object_detection'
  | 'tracking'
  | 'camera_geometry'
  | 'deep_learning'

interface CategoryMeta {
  id: CategoryId
  label: { en: string; vi: string }
}

const CATEGORIES: readonly CategoryMeta[] = [
  { id: 'foundations', label: { en: 'Foundations', vi: 'Nền tảng' } },
  { id: 'image_processing', label: { en: 'Image Processing', vi: 'Xử lý ảnh' } },
  { id: 'object_detection', label: { en: 'Object Detection', vi: 'Nhận diện vật thể' } },
  { id: 'tracking', label: { en: 'Tracking', vi: 'Theo dõi chuyển động' } },
  { id: 'camera_geometry', label: { en: 'Camera Geometry', vi: 'Hình học Camera' } },
  { id: 'deep_learning', label: { en: 'Deep Learning', vi: 'Học sâu' } },
]

interface Topic {
  id: string
  category: CategoryId
  title: { en: string; vi: string }
  tag: string
  summary: { en: string; vi: string }
  formula: string
  diagramCaption: { en: string; vi: string }
  note: { en: string; vi: string }
  diagram:
    | 'pixels'
    | 'conv'
    | 'edges'
    | 'bbox'
    | 'iou'
    | 'nms'
    | 'yolo'
    | 'landmarks'
    | 'optical'
    | 'calibration'
    | 'neural'
}

const TOPICS: readonly Topic[] = [
  {
    id: 'pixels',
    category: 'foundations',
    title: { en: 'Pixels, Tensors & Image Representation', vi: 'Điểm ảnh, Tensor & Biểu diễn ảnh' },
    tag: '01 · FOUNDATIONS',
    summary: {
      en: 'Digital images are sampled into discrete grids I(x, y, c). RGB tensors store H × W × 3 channels normalized to [0, 1] before neural inference.',
      vi: 'Ảnh số là lưới rời rạc I(x, y, c). Tensor RGB có kích thước H × W × 3, thường chuẩn hóa về [0, 1] trước khi đưa vào mô hình.',
    },
    formula: 'I ∈ ℝ^(H × W × C),   I_norm(x, y) = I(x, y) / 255.0',
    diagramCaption: {
      en: 'Discrete spatial grid mapped into normalized RGB channel tensors.',
      vi: 'Lưới không gian rời rạc được ánh xạ thành tensor RGB chuẩn hóa.',
    },
    note: {
      en: 'Aspect ratio normalization keeps spatial proportions intact during resize.',
      vi: 'Giữ đúng tỷ lệ khung hình giúp không làm méo hình học vật thể khi thu nhỏ.',
    },
    diagram: 'pixels',
  },
  {
    id: 'conv',
    category: 'image_processing',
    title: { en: 'Convolution & Feature Extraction', vi: 'Tích chập & Trích xuất đặc trưng' },
    tag: '02 · SPATIAL FILTERING',
    summary: {
      en: 'Learnable kernels K slide across spatial coordinates to extract local gradients, textures, and semantic motifs hierarchically.',
      vi: 'Bộ lọc K trượt trên không gian ảnh để trích xuất biên, vân bề mặt và đặc trưng ngữ nghĩa theo từng tầng.',
    },
    formula: '(I * K)(x, y) = Σ_i Σ_j I(x + i, y + j) · K(i, j)',
    diagramCaption: {
      en: 'Spatial kernel sliding over input pixels to produce a feature activation map.',
      vi: 'Kernel trượt trên vùng ảnh đầu vào để tạo bản đồ đặc trưng.',
    },
    note: {
      en: 'Early layers respond to oriented edges; deeper layers compose object parts.',
      vi: 'Các tầng đầu nhận biết cạnh và góc; tầng sâu kết hợp thành bộ phận vật thể.',
    },
    diagram: 'conv',
  },
  {
    id: 'edges',
    category: 'image_processing',
    title: { en: 'Edges & Corner Detection', vi: 'Phát hiện cạnh & Góc' },
    tag: '03 · CLASSICAL CV',
    summary: {
      en: 'Directional Sobel derivatives estimate gradient magnitude and angle; Harris corner response highlights regions changing intensity along two orthogonal axes.',
      vi: 'Đạo hàm Sobel ước lượng độ lớn và hướng gradient; góc Harris xuất hiện nơi cường độ sáng biến thiên mạnh theo hai hướng vuông góc.',
    },
    formula: '‖∇I‖ = √(G_x² + G_y²),   θ = atan2(G_y, G_x)',
    diagramCaption: {
      en: 'Orthogonal intensity gradients localize sharp corner keypoints.',
      vi: 'Gradient theo hai trục vuông góc giúp định vị các điểm góc sắc nét.',
    },
    note: {
      en: 'Clean corner features remain crucial for checkerboard camera calibration.',
      vi: 'Đặc trưng góc sắc nét là nền tảng cho hiệu chuẩn camera bằng bàn cờ.',
    },
    diagram: 'edges',
  },
  {
    id: 'bbox',
    category: 'object_detection',
    title: { en: 'Object Detection & Bounding Boxes', vi: 'Nhận diện vật thể & Bounding Box' },
    tag: '04 · LOCALIZATION',
    summary: {
      en: 'Detectors jointly predict class confidence p(c) and 2D box coordinates [x_c, y_c, w, h] normalized relative to frame dimensions.',
      vi: 'Mô hình nhận diện dự đoán đồng thời xác suất lớp p(c) và tọa độ hộp [x_c, y_c, w, h] chuẩn hóa theo kích thước ảnh.',
    },
    formula: 'b = (x_min, y_min, x_max, y_max) ↔ (x_c, y_c, w, h)',
    diagramCaption: {
      en: 'Normalized center-size bounding box coupled with class confidence score.',
      vi: 'Hộp bao chuẩn hóa theo tâm và kích thước kèm điểm tin cậy của lớp.',
    },
    note: {
      en: '3D bounding boxes extend representation to 8 projected world vertices plus orientation.',
      vi: 'Bounding box 3D mở rộng thành 8 đỉnh không gian kèm góc quay yaw/pitch/roll.',
    },
    diagram: 'bbox',
  },
  {
    id: 'iou',
    category: 'object_detection',
    title: { en: 'IoU — Intersection over Union', vi: 'IoU — Giao trên Hợp' },
    tag: '05 · METRICS',
    summary: {
      en: 'IoU measures spatial overlap accuracy between a predicted box B_p and ground-truth annotation B_gt in the range [0, 1].',
      vi: 'IoU đo độ trùng khớp không gian giữa khung dự đoán B_p và nhãn thực tế B_gt trong đoạn [0, 1].',
    },
    formula: 'IoU = Area(B_p ∩ B_gt) / Area(B_p ∪ B_gt)',
    diagramCaption: {
      en: 'Ratio between overlapping intersection region and combined union area.',
      vi: 'Tỷ số giữa phần diện tích giao nhau và tổng diện tích hợp của hai hộp.',
    },
    note: {
      en: 'Typical evaluation thresholds start at IoU >= 0.50 (mAP@50) up to 0.95.',
      vi: 'Ngưỡng đánh giá chuẩn thường bắt đầu từ IoU >= 0.50 đến 0.95.',
    },
    diagram: 'iou',
  },
  {
    id: 'nms',
    category: 'object_detection',
    title: { en: 'Non-Maximum Suppression (NMS)', vi: 'Khử trùng lặp Non-Maximum Suppression' },
    tag: '06 · POST-PROCESSING',
    summary: {
      en: 'NMS removes duplicate overlapping proposals for the same object by retaining highest-confidence boxes and suppressing neighbors above an IoU threshold.',
      vi: 'NMS loại bỏ các hộp dự đoán chồng lấn cùng một vật thể bằng cách giữ hộp điểm cao nhất và loại bỏ các hộp có IoU vượt ngưỡng.',
    },
    formula: 'suppress(B_i)  if  IoU(B_best, B_i) > τ_nms',
    diagramCaption: {
      en: 'Retains peak-confidence proposal while suppressing redundant overlaps.',
      vi: 'Giữ lại khung có độ tin cậy cao nhất và loại bỏ các khung trùng lặp.',
    },
    note: {
      en: 'Lower τ_nms reduces duplicates cleanly when tuning crowded camera scenes.',
      vi: 'Giảm τ_nms giúp hạn chế khung chồng chéo trong cảnh đông vật thể.',
    },
    diagram: 'nms',
  },
  {
    id: 'yolo',
    category: 'object_detection',
    title: { en: 'YOLO — Real-Time Detection Overview', vi: 'Tổng quan YOLO nhận diện thời gian thực' },
    tag: '07 · ARCHITECTURE',
    summary: {
      en: 'Single-stage detectors like YOLO11 predict dense multi-scale feature maps in a single forward pass for low-latency real-time video.',
      vi: 'Bộ nhận diện một giai đoạn như YOLO11 dự đoán trực tiếp trên bản đồ đặc trưng đa tỷ lệ trong một lượt truyền thẳng để đạt độ trễ thấp.',
    },
    formula: 'Backbone (CSP) → Neck (FPN / PAN) → Decoupled Head',
    diagramCaption: {
      en: 'Single-pass multi-scale detection pipeline built for real-time video.',
      vi: 'Pipeline nhận diện một lượt truyền thẳng đa tỷ lệ cho video thời gian thực.',
    },
    note: {
      en: 'Paired with MediaPipe HandLandmarker in this repository Python pipeline (yolo11n).',
      vi: 'Được kết hợp cùng MediaPipe HandLandmarker trong pipeline Python của repo (yolo11n).',
    },
    diagram: 'yolo',
  },
  {
    id: 'landmarks',
    category: 'tracking',
    title: { en: 'Hand Landmarks & Pose Estimation', vi: 'Điểm mốc bàn tay & Ước lượng tư thế' },
    tag: '08 · KINEMATICS',
    summary: {
      en: 'MediaPipe HandLandmarker estimates 21 anatomical 3D joints per hand (wrist, MCP, PIP, DIP, tip) from cropped hand ROIs.',
      vi: 'MediaPipe HandLandmarker xác định 21 khớp 3D trên mỗi bàn tay (cổ tay và các đốt ngón) từ vùng quan tâm ROI.',
    },
    formula: 'L = { (x_k, y_k, z_k) }_{k=0..20}',
    diagramCaption: {
      en: '21-joint hand kinematic skeleton anchored at the wrist landmark.',
      vi: 'Khung xương động học 21 khớp tay lấy cổ tay làm gốc tọa độ.',
    },
    note: {
      en: 'Relative fingertip-to-PIP distances let us infer finger counts and AR gestures robustly.',
      vi: 'So sánh khoảng cách đầu ngón và khớp PIP giúp đếm ngón và kích hoạt hiệu ứng AR ổn định.',
    },
    diagram: 'landmarks',
  },
  {
    id: 'optical',
    category: 'tracking',
    title: { en: 'Optical Flow & Motion Tracking', vi: 'Optical Flow & Theo dõi chuyển động' },
    tag: '09 · TEMPORAL CV',
    summary: {
      en: 'Optical flow estimates apparent 2D displacement vectors (u, v) between frames assuming short-term brightness constancy.',
      vi: 'Optical Flow ước lượng vector dịch chuyển (u, v) giữa các khung hình liên tiếp dựa trên giả định bảo toàn độ sáng.',
    },
    formula: 'I_x · u + I_y · v + I_t = 0',
    diagramCaption: {
      en: 'Dense displacement vector field (u, v) tracked across consecutive frames.',
      vi: 'Trường vector dịch chuyển (u, v) qua các khung hình liên tiếp.',
    },
    note: {
      en: 'Temporal EMA smoothing keeps AR hand trails steady without high-frequency jitter.',
      vi: 'Bộ lọc làm mượt EMA theo thời gian giúp hiệu ứng AR bám tay ổn định, ít rung.',
    },
    diagram: 'optical',
  },
  {
    id: 'calibration',
    category: 'camera_geometry',
    title: { en: 'Camera Calibration & Intrinsics', vi: 'Hiệu chuẩn Camera & Tham số nội tại' },
    tag: '10 · GEOMETRY',
    summary: {
      en: 'Pinhole projection maps 3D camera coordinates to 2D image pixels via focal lengths (f_x, f_y), principal point (c_x, c_y), and radial distortion.',
      vi: 'Mô hình lỗ kim ánh xạ điểm 3D vào pixel 2D thông qua tiêu cự (f_x, f_y), tâm quang học (c_x, c_y) và méo thấu kính.',
    },
    formula: 'K = [[f_x, 0, c_x], [0, f_y, c_y], [0, 0, 1]]',
    diagramCaption: {
      en: 'Planar checkerboard pattern used to solve camera intrinsics and lens distortion.',
      vi: 'Mẫu bàn cờ phẳng dùng để giải ma trận nội tại và hệ số méo thấu kính.',
    },
    note: {
      en: 'Multi-angle checkerboard captures let calibration pipelines solve intrinsics and distortion accurately.',
      vi: 'Thu nhiều góc bàn cờ chuẩn giúp bài toán hiệu chuẩn giải chính xác tiêu cự và méo thấu kính.',
    },
    diagram: 'calibration',
  },
  {
    id: 'neural',
    category: 'deep_learning',
    title: { en: 'Neural Networks & Gradient Descent', vi: 'Mạng nơ-ron & Hạ gradient' },
    tag: '11 · OPTIMIZATION',
    summary: {
      en: 'Model weights θ update iteratively against loss gradients ∇_θ L via backpropagation to minimize classification and localization error.',
      vi: 'Trọng số θ được cập nhật lặp đi lặp lại theo hướng ngược gradient của hàm mất mát qua lan truyền ngược.',
    },
    formula: 'θ_{t+1} = θ_t - η · ∇_θ L(θ_t)',
    diagramCaption: {
      en: 'Forward feature pass paired with iterative gradient-descent weight updates.',
      vi: 'Lượt truyền thẳng kết hợp cập nhật trọng số bằng hạ gradient.',
    },
    note: {
      en: 'Quantized runtime graphs let edge devices run computer vision smoothly.',
      vi: 'Tối ưu và lượng tử hóa mô hình giúp thị giác máy tính chạy mượt trên thiết bị biên.',
    },
    diagram: 'neural',
  },
]

function TopicDiagram({ kind }: { kind: Topic['diagram'] }) {
  return (
    <svg viewBox="0 0 360 116" className="cvlib-diagram-svg" aria-hidden="true">
      {kind === 'pixels' && (
        <>
          {[0, 1, 2, 3].map(r => [0, 1, 2, 3].map(c => (
            <rect
              key={`${r}-${c}`}
              x={40 + c * 22}
              y={19 + r * 19}
              width={20}
              height={17}
              rx={2}
              fill={['#4C4236', '#8F806E', '#D9C4A5', '#91A187'][(r + c) % 4]}
            />
          )))}
          <text x={164} y={50} fill="#E8DECE" fontSize="11.5" fontFamily="monospace">Tensor [H × W × 3]</text>
          <text x={164} y={70} fill="#BAA78C" fontSize="10.5" fontFamily="monospace">0..255 → [0.0, 1.0]</text>
        </>
      )}
      {kind === 'conv' && (
        <>
          <rect x={30} y={22} width={72} height={72} rx={3} fill="none" stroke="#BAA78C" strokeWidth="1.5" />
          <rect x={46} y={34} width={36} height={36} rx={2} fill="rgb(145 161 135 / 0.28)" stroke="#91A187" />
          <line x1={86} y1={52} x2={156} y2={52} stroke="#D9C4A5" strokeDasharray="3 3" />
          <rect x={162} y={30} width={56} height={56} rx={3} fill="rgb(217 196 165 / 0.18)" stroke="#E8DECE" />
          <text x={236} y={55} fill="#D9C4A5" fontSize="11" fontFamily="monospace">Feature Map</text>
          <text x={236} y={73} fill="#8F806E" fontSize="10" fontFamily="monospace">(I * K)(x, y)</text>
        </>
      )}
      {kind === 'edges' && (
        <>
          <rect x={44} y={25} width={76} height={64} fill="none" stroke="#D9C4A5" strokeWidth="2" />
          <circle cx={44} cy={25} r={5} fill="#91A187" />
          <circle cx={120} cy={25} r={5} fill="#91A187" />
          <circle cx={120} cy={89} r={5} fill="#91A187" />
          <text x={152} y={52} fill="#E8DECE" fontSize="11" fontFamily="monospace">∇x, ∇y corners</text>
          <text x={152} y={72} fill="#BAA78C" fontSize="10" fontFamily="monospace">min eigenvalue λ &gt; τ</text>
        </>
      )}
      {(kind === 'bbox' || kind === 'yolo') && (
        <>
          <rect x={38} y={24} width={104} height={68} rx={3} fill="none" stroke="#91A187" strokeWidth="1.8" strokeDasharray="4 2" />
          <rect x={38} y={13} width={78} height={15} fill="#91A187" rx={2} />
          <text x={44} y={23} fill="#171410" fontSize="9.5" fontFamily="monospace">object 0.94</text>
          <text x={164} y={50} fill="#E8DECE" fontSize="11" fontFamily="monospace">[xc, yc, w, h]</text>
          <text x={164} y={70} fill="#BAA78C" fontSize="10" fontFamily="monospace">class + conf score</text>
        </>
      )}
      {(kind === 'iou' || kind === 'nms') && (
        <>
          <rect x={46} y={24} width={70} height={54} rx={2} fill="rgb(217 196 165 / 0.14)" stroke="#D9C4A5" strokeWidth="1.5" />
          <rect x={78} y={38} width={70} height={54} rx={2} fill="rgb(145 161 135 / 0.24)" stroke="#91A187" strokeWidth="1.5" />
          <text x={172} y={50} fill="#E8DECE" fontSize="11" fontFamily="monospace">Overlap ∩ / Union ∪</text>
          <text x={172} y={70} fill="#BAA78C" fontSize="10" fontFamily="monospace">Keep highest p(c)</text>
        </>
      )}
      {kind === 'landmarks' && (
        <>
          {[[76, 90], [70, 58], [56, 35], [76, 22], [95, 29], [108, 46]].map(([x, y], i, arr) => (
            <g key={i}>
              {i > 0 && <line x1={arr[0][0]} y1={arr[0][1]} x2={x} y2={y} stroke="#BAA78C" strokeWidth="1.5" />}
              <circle cx={x} cy={y} r={3.8} fill={i === 0 ? '#D9C4A5' : '#91A187'} />
            </g>
          ))}
          <text x={152} y={50} fill="#E8DECE" fontSize="11" fontFamily="monospace">21 landmarks (x,y,z)</text>
          <text x={152} y={70} fill="#BAA78C" fontSize="10" fontFamily="monospace">hand kinematic graph</text>
        </>
      )}
      {kind === 'optical' && (
        <>
          {[0, 1, 2].map(r => [0, 1, 2, 3].map(c => (
            <g key={`${r}-${c}`}>
              <circle cx={44 + c * 30} cy={28 + r * 28} r={2.2} fill="#BAA78C" />
              <line x1={44 + c * 30} y1={28 + r * 28} x2={60 + c * 30} y2={19 + r * 28} stroke="#91A187" strokeWidth="1.6" />
            </g>
          )))}
          <text x={182} y={58} fill="#E8DECE" fontSize="11" fontFamily="monospace">Motion field (u, v)</text>
        </>
      )}
      {kind === 'calibration' && (
        <>
          {[0, 1, 2, 3].map(r => [0, 1, 2, 3, 4].map(c => (
            <rect
              key={`${r}-${c}`}
              x={38 + c * 17}
              y={23 + r * 17}
              width={17}
              height={17}
              fill={(r + c) % 2 === 0 ? '#E8DECE' : '#352D25'}
            />
          )))}
          <text x={148} y={50} fill="#E8DECE" fontSize="10.5" fontFamily="monospace">Intrinsics K (fx, fy, cx, cy)</text>
          <text x={148} y={70} fill="#BAA78C" fontSize="10" fontFamily="monospace">Distortion k1, k2, p1, p2</text>
        </>
      )}
      {kind === 'neural' && (
        <>
          {[28, 57, 86].map(y1 => [40, 74].map(y2 => (
            <line key={`${y1}-${y2}`} x1={62} y1={y1} x2={126} y2={y2} stroke="#4C4236" strokeWidth="1.4" />
          )))}
          {[28, 57, 86].map(y => <circle key={`a-${y}`} cx={62} cy={y} r={5.2} fill="#D9C4A5" />)}
          {[40, 74].map(y => <circle key={`b-${y}`} cx={126} cy={y} r={6.2} fill="#91A187" />)}
          <text x={160} y={50} fill="#E8DECE" fontSize="11" fontFamily="monospace">Forward y = f(x; θ)</text>
          <text x={160} y={70} fill="#BAA78C" fontSize="10" fontFamily="monospace">Backprop −η∇L</text>
        </>
      )}
    </svg>
  )
}

export default function CVLibraryModal() {
  const { lang } = useVision()
  const vi = lang === 'vi'
  const [selectedId, setSelectedId] = useState(TOPICS[0].id)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const readerRef = useRef<HTMLDivElement>(null)

  const activeIdx = Math.max(0, TOPICS.findIndex(t => t.id === selectedId))
  const active = TOPICS[activeIdx]
  const prevTopic = activeIdx > 0 ? TOPICS[activeIdx - 1] : null
  const nextTopic = activeIdx < TOPICS.length - 1 ? TOPICS[activeIdx + 1] : null
  const activeCategory = CATEGORIES.find(c => c.id === active.category)
  const progressPct = Math.round(((activeIdx + 1) / TOPICS.length) * 100)

  const selectTopic = (id: string) => {
    setSelectedId(id)
    setMobileMenuOpen(false)
    readerRef.current?.scrollTo({ top: 0, behavior: 'auto' })
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'BUTTON')) return
      if (e.key === 'ArrowLeft' && prevTopic) {
        setSelectedId(prevTopic.id)
      } else if (e.key === 'ArrowRight' && nextTopic) {
        setSelectedId(nextTopic.id)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [prevTopic, nextTopic])

  const progressBadge = (
    <div className="cvlib-progress-pill" aria-label={vi ? `Bài ${activeIdx + 1} trên ${TOPICS.length}` : `Module ${activeIdx + 1} of ${TOPICS.length}`}>
      <span className="cvlib-progress-text">
        {String(activeIdx + 1).padStart(2, '0')} / {TOPICS.length}
      </span>
      <span className="cvlib-progress-bar" aria-hidden="true">
        <span className="cvlib-progress-fill" style={{ width: `${progressPct}%` }} />
      </span>
    </div>
  )

  return (
    <WorkspaceDialog
      slug="bookshelf / cv_library"
      title={vi ? 'Thư viện Thị giác Máy tính' : 'Computer Vision Handbook'}
      subtitle={vi ? '11 chuyên đề cốt lõi · phân loại theo lĩnh vực nghiên cứu' : '11 core study modules curated by discipline'}
      wide
      headerExtra={progressBadge}
    >
      {/* Mobile collapsible chapter picker */}
      <div className="cvlib-mobile-picker">
        <button
          type="button"
          className="cvlib-picker-trigger"
          aria-expanded={mobileMenuOpen}
          onClick={() => setMobileMenuOpen(o => !o)}
        >
          <span className="cvlib-picker-left">
            <List size={15} aria-hidden="true" />
            <span className="cvlib-picker-num">{String(activeIdx + 1).padStart(2, '0')}</span>
            <span className="cvlib-picker-title">{active.title[lang]}</span>
          </span>
          <ChevronDown
            size={16}
            className={`cvlib-picker-chevron ${mobileMenuOpen ? 'is-open' : ''}`}
            aria-hidden="true"
          />
        </button>

        {mobileMenuOpen && (
          <nav className="cvlib-mobile-drawer" aria-label={vi ? 'Mục lục chuyên đề' : 'Handbook chapters'}>
            {CATEGORIES.map(cat => {
              const catTopics = TOPICS.filter(t => t.category === cat.id)
              return (
                <div key={cat.id} className="cvlib-cat-group">
                  <div className="cvlib-cat-label">{cat.label[lang]}</div>
                  {catTopics.map(topic => {
                    const num = TOPICS.findIndex(t => t.id === topic.id) + 1
                    return (
                      <button
                        key={topic.id}
                        type="button"
                        className="cvlib-nav-item"
                        aria-current={topic.id === active.id ? 'true' : undefined}
                        onClick={() => selectTopic(topic.id)}
                      >
                        <span className="cvlib-nav-num">{String(num).padStart(2, '0')}</span>
                        <span className="cvlib-nav-title">{topic.title[lang]}</span>
                      </button>
                    )
                  })}
                </div>
              )
            })}
          </nav>
        )}
      </div>

      <div className="cvlib-layout">
        {/* Desktop categorized chapter sidebar */}
        <nav className="cvlib-sidebar" aria-label={vi ? 'Mục lục chuyên đề' : 'Handbook chapters'}>
          {CATEGORIES.map(cat => {
            const catTopics = TOPICS.filter(t => t.category === cat.id)
            return (
              <div key={cat.id} className="cvlib-cat-group">
                <div className="cvlib-cat-label">{cat.label[lang]}</div>
                {catTopics.map(topic => {
                  const num = TOPICS.findIndex(t => t.id === topic.id) + 1
                  return (
                    <button
                      key={topic.id}
                      type="button"
                      className="cvlib-nav-item"
                      aria-current={topic.id === active.id ? 'true' : undefined}
                      onClick={() => selectTopic(topic.id)}
                    >
                      <span className="cvlib-nav-num">{String(num).padStart(2, '0')}</span>
                      <span className="cvlib-nav-title">{topic.title[lang]}</span>
                    </button>
                  )
                })}
              </div>
            )
          })}
        </nav>

        {/* Main reading column */}
        <article ref={readerRef} className="cvlib-reader">
          <div className="cvlib-reader-inner">
            <div className="cvlib-eyebrow-row">
              <span className="cvlib-eyebrow">
                {activeCategory?.label[lang]} · {active.tag}
              </span>
              <BookOpen size={15} className="cvlib-eyebrow-icon" aria-hidden="true" />
            </div>

            <h2 className="cvlib-lesson-title">{active.title[lang]}</h2>

            <p className="cvlib-summary">{active.summary[lang]}</p>

            <figure className="cvlib-figure">
              <TopicDiagram kind={active.diagram} />
              <figcaption className="cvlib-figcaption">{active.diagramCaption[lang]}</figcaption>
            </figure>

            <section className="cvlib-formula-section" aria-label={vi ? 'Biểu thức toán học' : 'Mathematical formulation'}>
              <span className="cvlib-section-label">
                {vi ? 'Biểu thức / Biểu diễn' : 'Formulation'}
              </span>
              <div className="cvlib-formula-box">{active.formula}</div>
            </section>

            <aside className="cvlib-note">
              <span className="cvlib-note-label">{vi ? 'Ghi chú thực hành' : 'Applied Note'}</span>
              <p>{active.note[lang]}</p>
            </aside>

            <nav className="cvlib-pager" aria-label={vi ? 'Điều hướng bài học' : 'Lesson navigation'}>
              <button
                type="button"
                className="cvlib-pager-btn"
                disabled={!prevTopic}
                onClick={() => prevTopic && selectTopic(prevTopic.id)}
              >
                <ArrowLeft size={14} aria-hidden="true" />
                <span className="cvlib-pager-meta">
                  <small>{vi ? 'Bài trước' : 'Previous'}</small>
                  <strong>{prevTopic ? prevTopic.title[lang] : '—'}</strong>
                </span>
              </button>

              <button
                type="button"
                className="cvlib-pager-btn is-next"
                disabled={!nextTopic}
                onClick={() => nextTopic && selectTopic(nextTopic.id)}
              >
                <span className="cvlib-pager-meta">
                  <small>{vi ? 'Bài tiếp' : 'Next'}</small>
                  <strong>{nextTopic ? nextTopic.title[lang] : '—'}</strong>
                </span>
                <ArrowRight size={14} aria-hidden="true" />
              </button>
            </nav>
          </div>
        </article>
      </div>
    </WorkspaceDialog>
  )
}
