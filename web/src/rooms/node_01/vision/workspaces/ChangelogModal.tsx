import { FileText } from 'lucide-react'
import { useVision } from '../VisionContext'
import { WorkspaceDialog } from './WorkspaceDialog'

const ENTRIES = [
  {
    ref: 'commit c63b95b · 2026-11-29',
    title: {
      en: 'Add real-time camera detection and hand gesture effects',
      vi: 'Khởi tạo nhận diện camera thời gian thực và hiệu ứng cử chỉ tay',
    },
    items: {
      en: [
        'Python desktop pipeline (`main.py`, `hand_tracking.py`) powered by `yolo11n.pt` + MediaPipe `hand_landmarker.task`.',
        'Real-time modular effects (`heart_effects.py`, `energy_box_effects.py`, `portal_effects.py`) with 41 passing Python unit tests.',
      ],
      vi: [
        'Pipeline Python desktop (`main.py`, `hand_tracking.py`) kết hợp `yolo11n.pt` + MediaPipe `hand_landmarker.task`.',
        'Các mô-đun hiệu ứng cử chỉ (`heart_effects.py`, `energy_box_effects.py`, `portal_effects.py`) cùng 41 unit tests.',
      ],
    },
  },
  {
    ref: 'web workspace · softlab',
    title: {
      en: 'softlab 3D Workspace, Bilingual Terminal & MediaPipe Web Runtime',
      vi: 'Không gian 3D softlab, Terminal Song ngữ & Runtime Web MediaPipe',
    },
    items: {
      en: [
        'Unified Warm Minimalism × Retro Hacker Terminal × Japandi design system (`Espresso / Walnut / Mocha / Sand / Cream / Sage`).',
        'State-machine room transition (`TERMINAL -> ROOM_SELECTION -> LOADING -> SIMULATED_WARNINGS -> RECOVERY -> ACCESS_GRANTED -> ROOM_ACTIVE`).',
        'Single shared webcam stream + single Web Worker MediaPipe HandLandmarker inference loop shared between 3D monitor and Webcam Studio.',
      ],
      vi: [
        'Hệ thống thiết kế Warm Minimalism × Retro Hacker Terminal × Japandi (`Espresso / Walnut / Mocha / Sand / Cream / Sage`).',
        'Chuẩn hóa state machine chuyển phòng và chuyển ngữ tức thì Anh / Việt qua lệnh `lang` hoặc nút chuyển đổi.',
        'Luồng webcam dùng chung + suy luận MediaPipe HandLandmarker trong Web Worker phục vụ cả màn hình 3D lẫn Webcam Studio.',
      ],
    },
  },
  {
    ref: 'node_01 / vision · expansion',
    title: {
      en: 'Multi-Object Interactive Computer Vision Workspace',
      vi: 'Mở rộng Không gian Thị giác Máy tính Đa vật thể Tương tác',
    },
    items: {
      en: [
        'Centralized interaction registry across desk instruments, wall gallery, Porsche 911 GT3 RS 3D study, CV Library, Calibration, Dataset Explorer, and System Monitor.',
        'Lazy-loaded modal workspaces preserving 3D scene camera pose without blocking WebGL frame time.',
      ],
      vi: [
        'Tích hợp registry tương tác thống nhất cho toàn bộ vật thể trên bàn và tường: Terminal, Thư viện CV, Porsche 3D, Hiệu chuẩn, Dataset YOLO & Giám sát hệ thống.',
        'Tất cả giao diện con được nạp lười (lazy-load) và giữ nguyên góc xoay camera 3D khi đóng.',
      ],
    },
  },
] as const

export default function ChangelogModal() {
  const { lang } = useVision()
  const vi = lang === 'vi'

  return (
    <WorkspaceDialog
      slug="notebook / changelog"
      title={vi ? 'Sổ tay & Nhật ký Phát triển' : 'Engineering Notebook & Changelog'}
      subtitle={vi ? 'Ghi chú kiến trúc dựa trên lịch sử mã nguồn thực tế trong repository' : 'Grounded project notes traced directly from repository history'}
    >
      <div className="ws-nav-list" style={{ gap: 12 }}>
        {ENTRIES.map(entry => (
          <article key={entry.ref} className="ws-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span className="ws-path">{entry.ref}</span>
              <FileText size={14} color="#A68A64" aria-hidden="true" />
            </div>
            <h3>{entry.title[lang]}</h3>
            <ul style={{ margin: '2px 0 0', paddingLeft: 18, color: '#D8C3A5', fontSize: '0.76rem', lineHeight: 1.55 }}>
              {entry.items[lang].map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          </article>
        ))}
      </div>
    </WorkspaceDialog>
  )
}
