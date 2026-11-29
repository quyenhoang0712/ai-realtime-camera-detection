import { useEffect, useRef, useState } from 'react'
import { Pause, Play, Repeat, SkipBack, SkipForward, Upload, Volume2, VolumeX } from 'lucide-react'
import { useVision } from '../VisionContext'
import { WorkspaceDialog } from './WorkspaceDialog'

interface TrackItem {
  id: string
  title: string
  artist: string
  durationSec: number
  kind: 'synth-pad' | 'synth-rain' | 'synth-drone' | 'local'
  url?: string
  freqs?: readonly number[]
}

const BUILTIN_TRACKS: readonly TrackItem[] = [
  {
    id: 'warm-tape',
    title: 'Warm Tape Study (Lo-Fi Ambient)',
    artist: 'softlab · web audio synth',
    durationSec: 240,
    kind: 'synth-pad',
    freqs: [130.81, 196.0, 246.94, 293.66],
  },
  {
    id: 'japandi-rain',
    title: 'Japandi Rain & Pine',
    artist: 'softlab · procedural texture',
    durationSec: 300,
    kind: 'synth-rain',
    freqs: [110.0, 164.81, 220.0],
  },
  {
    id: 'espresso-shift',
    title: 'Espresso Late Shift (92 Hz Bed)',
    artist: 'softlab · warm analog chord',
    durationSec: 210,
    kind: 'synth-drone',
    freqs: [92.5, 138.59, 185.0, 277.18],
  },
]

function formatSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
}

export default function MusicPlayerModal() {
  const { lang } = useVision()
  const vi = lang === 'vi'
  const [tracks, setTracks] = useState<TrackItem[]>([...BUILTIN_TRACKS])
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [repeat, setRepeat] = useState(false)
  const [muted, setMuted] = useState(false)
  const [volume, setVolume] = useState(0.55)
  const [elapsed, setElapsed] = useState(0)

  const ctxRef = useRef<AudioContext | null>(null)
  const masterRef = useRef<GainNode | null>(null)
  const cleanupSynthRef = useRef<(() => void) | null>(null)
  const audioElRef = useRef<HTMLAudioElement | null>(null)
  const localUrlsRef = useRef<string[]>([])

  const track = tracks[index] ?? tracks[0]

  const stopAll = () => {
    cleanupSynthRef.current?.()
    cleanupSynthRef.current = null
    if (audioElRef.current) {
      audioElRef.current.pause()
      audioElRef.current = null
    }
  }

  useEffect(() => {
    if (masterRef.current && ctxRef.current) {
      masterRef.current.gain.setTargetAtTime(muted ? 0 : volume * 0.24, ctxRef.current.currentTime, 0.04)
    }
    if (audioElRef.current) {
      audioElRef.current.volume = muted ? 0 : volume
    }
  }, [volume, muted])

  useEffect(() => {
    stopAll()
    if (!playing || !track) return

    if (track.kind === 'local' && track.url) {
      const audio = new Audio(track.url)
      audio.volume = muted ? 0 : volume
      audio.loop = repeat
      audio.currentTime = elapsed < track.durationSec ? elapsed : 0
      audioElRef.current = audio
      const onTime = () => setElapsed(audio.currentTime)
      const onEnded = () => {
        if (!repeat) {
          setElapsed(0)
          setIndex(i => (i + 1) % tracks.length)
        }
      }
      audio.addEventListener('timeupdate', onTime)
      audio.addEventListener('ended', onEnded)
      void audio.play().catch(() => setPlaying(false))
      return () => {
        audio.removeEventListener('timeupdate', onTime)
        audio.removeEventListener('ended', onEnded)
        audio.pause()
      }
    }

    const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!AudioCtor) {
      setPlaying(false)
      return
    }
    const ctx = ctxRef.current ?? new AudioCtor()
    ctxRef.current = ctx
    if (ctx.state === 'suspended') void ctx.resume()

    const master = ctx.createGain()
    master.gain.value = muted ? 0 : volume * 0.24
    masterRef.current = master

    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = track.kind === 'synth-rain' ? 680 : 520
    filter.Q.value = 0.7

    filter.connect(master)
    master.connect(ctx.destination)

    const oscs: OscillatorNode[] = []
    for (const freq of track.freqs ?? [130.81, 196.0]) {
      const osc = ctx.createOscillator()
      const oscGain = ctx.createGain()
      osc.type = track.kind === 'synth-drone' ? 'triangle' : 'sine'
      osc.frequency.value = freq
      oscGain.gain.value = 0.24 / (track.freqs?.length || 1)
      osc.connect(oscGain)
      oscGain.connect(filter)
      osc.start()
      oscs.push(osc)
    }

    let noiseSrc: AudioBufferSourceNode | null = null
    if (track.kind === 'synth-rain') {
      const len = ctx.sampleRate * 2
      const buffer = ctx.createBuffer(1, len, ctx.sampleRate)
      const data = buffer.getChannelData(0)
      let lastOut = 0
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1
        data[i] = (lastOut + 0.04 * white) / 1.04
        lastOut = data[i]
      }
      noiseSrc = ctx.createBufferSource()
      noiseSrc.buffer = buffer
      noiseSrc.loop = true
      const noiseGain = ctx.createGain()
      noiseGain.gain.value = 0.28
      noiseSrc.connect(noiseGain)
      noiseGain.connect(filter)
      noiseSrc.start()
    }

    const timer = window.setInterval(() => {
      setElapsed(prev => {
        if (prev + 1 >= track.durationSec) {
          if (repeat) return 0
          setIndex(i => (i + 1) % tracks.length)
          return 0
        }
        return prev + 1
      })
    }, 1000)

    cleanupSynthRef.current = () => {
      window.clearInterval(timer)
      oscs.forEach(o => {
        try { o.stop() } catch { /* noop */ }
        o.disconnect()
      })
      if (noiseSrc) {
        try { noiseSrc.stop() } catch { /* noop */ }
        noiseSrc.disconnect()
      }
      filter.disconnect()
      master.disconnect()
    }

    return () => {
      cleanupSynthRef.current?.()
      cleanupSynthRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, index, track?.id, repeat])

  useEffect(() => {
    const urls = localUrlsRef.current
    return () => {
      stopAll()
      if (ctxRef.current) void ctxRef.current.close()
      urls.forEach(u => URL.revokeObjectURL(u))
    }
  }, [])

  const onUploadAudio = (files: FileList | null) => {
    if (!files?.length) return
    const nextTracks: TrackItem[] = []
    for (const file of Array.from(files)) {
      const url = URL.createObjectURL(file)
      localUrlsRef.current.push(url)
      nextTracks.push({
        id: `local-${Date.now()}-${file.name}`,
        title: file.name.replace(/\.[^.]+$/, ''),
        artist: vi ? 'tệp âm thanh cục bộ' : 'local audio file',
        durationSec: 180,
        kind: 'local',
        url,
      })
    }
    setTracks(prev => {
      const merged = [...prev, ...nextTracks]
      setIndex(prev.length)
      return merged
    })
    setElapsed(0)
  }

  return (
    <WorkspaceDialog
      slug="speakers / music_player"
      title={vi ? 'Trình phát Âm thanh Ambient' : 'Ambient Focus Audio Player'}
      subtitle={vi ? 'Loa bàn · Âm thanh tổng hợp Web Audio & tệp nhạc cục bộ (chỉ phát khi bấm Play)' : 'Desk speakers · Web Audio procedural ambience & local files (manual play only)'}
    >
      <div className="ws-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <div>
            <span className="ws-path">{playing ? (vi ? 'ĐANG PHÁT' : 'PLAYING') : (vi ? 'TẠM DỪNG' : 'PAUSED')}</span>
            <h3 style={{ marginTop: 4 }}>{track.title}</h3>
            <p className="ws-muted" style={{ margin: '2px 0 0' }}>{track.artist}</p>
          </div>
          <label className="button" style={{ cursor: 'pointer' }}>
            <Upload size={14} aria-hidden="true" />
            <span>{vi ? 'Tải nhạc cá nhân' : 'Load Audio'}</span>
            <input type="file" accept="audio/*" multiple hidden onChange={e => onUploadAudio(e.target.files)} />
          </label>
        </div>

        <div className="ws-range-row" style={{ marginTop: 8 }}>
          <div className="ws-range-label">
            <span>{formatSec(elapsed)}</span>
            <span>{formatSec(track.durationSec)}</span>
          </div>
          <input
            type="range"
            className="ws-slider"
            min={0}
            max={Math.max(1, Math.floor(track.durationSec))}
            value={Math.min(elapsed, track.durationSec)}
            onChange={e => {
              const v = Number(e.target.value)
              setElapsed(v)
              if (audioElRef.current) audioElRef.current.currentTime = v
            }}
            aria-label={vi ? 'Tiến trình bài nhạc' : 'Track progress'}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginTop: 6 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              className="button icon"
              onClick={() => {
                setElapsed(0)
                setIndex(i => (i + tracks.length - 1) % tracks.length)
              }}
              aria-label={vi ? 'Bài trước' : 'Previous track'}
            >
              <SkipBack size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="button primary"
              onClick={() => setPlaying(p => !p)}
            >
              {playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
              <span>{playing ? (vi ? 'Tạm dừng' : 'Pause') : (vi ? 'Phát nhạc' : 'Play')}</span>
            </button>
            <button
              type="button"
              className="button icon"
              onClick={() => {
                setElapsed(0)
                setIndex(i => (i + 1) % tracks.length)
              }}
              aria-label={vi ? 'Bài tiếp theo' : 'Next track'}
            >
              <SkipForward size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="ws-chip"
              aria-pressed={repeat}
              onClick={() => setRepeat(r => !r)}
              title={vi ? 'Lặp lại bài hát' : 'Repeat track'}
            >
              <Repeat size={14} aria-hidden="true" />
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 160 }}>
            <button
              type="button"
              className="button icon"
              onClick={() => setMuted(m => !m)}
              aria-label={muted ? (vi ? 'Bật tiếng' : 'Unmute') : (vi ? 'Tắt tiếng' : 'Mute')}
            >
              {muted ? <VolumeX size={16} aria-hidden="true" /> : <Volume2 size={16} aria-hidden="true" />}
            </button>
            <input
              type="range"
              className="ws-slider"
              min={0}
              max={1}
              step={0.02}
              value={muted ? 0 : volume}
              onChange={e => {
                setMuted(false)
                setVolume(Number(e.target.value))
              }}
              aria-label={vi ? 'Âm lượng' : 'Volume'}
            />
          </div>
        </div>
      </div>

      <div className="ws-nav-list" role="list" aria-label={vi ? 'Danh sách phát' : 'Track list'}>
        {tracks.map((item, idx) => (
          <button
            key={item.id}
            type="button"
            className="ws-nav-item"
            aria-current={idx === index ? 'true' : undefined}
            onClick={() => {
              setElapsed(0)
              setIndex(idx)
            }}
          >
            {String(idx + 1).padStart(2, '0')} · {item.title} — {item.artist}
          </button>
        ))}
      </div>
    </WorkspaceDialog>
  )
}
