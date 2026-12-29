import { useEffect, useId, useRef, useState } from 'react'
import { ImageUp, Move } from 'lucide-react'
import { useLang } from '@/lib/i18n'
import { COVER } from './story'
import { NewsImage } from './news-image'
import { cropRect, firstCrop, MAX_ZOOM, settle, type Crop } from './crop'

const TYPES = ['image/jpeg', 'image/png', 'image/webp']
const MAX_BYTES = 12 * 1024 * 1024

/** Read as data:, because the site's content policy allows data: pictures and not blob: ones. */
async function open(file: File): Promise<HTMLImageElement> {
  // The system file picker can report an empty or generic MIME for a valid WebP.
  // Check the signature before decoding, then send only the canvas output.
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  const matches = (...bytes: number[]) => bytes.every((b, i) => header[i] === b)
  let mime: string
  if (matches(0xff, 0xd8, 0xff)) mime = 'image/jpeg'
  else if (matches(137, 80, 78, 71, 13, 10, 26, 10)) mime = 'image/png'
  else if (matches(82, 73, 70, 70) && String.fromCharCode(...header.slice(8)) === 'WEBP') mime = 'image/webp'
  else throw new TypeError('Unsupported cover')
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file.slice(0, file.size, mime))
  })
  const image = new Image()
  image.src = url
  await image.decode()
  return image
}

function develop(image: HTMLImageElement, crop: Crop): string {
  const canvas = document.createElement('canvas')
  canvas.width = COVER.width
  canvas.height = COVER.height
  const { x, y, w, h } = cropRect(image.naturalWidth, image.naturalHeight, crop)
  const context = canvas.getContext('2d')!
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, x, y, w, h, 0, 0, COVER.width, COVER.height)
  const webp = canvas.toDataURL('image/webp', 0.82)
  return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', 0.84)
}

/**
 * The cover: choose a picture, place it behind a fixed 16:9 window, and see the slide before saving.
 * Drag, the arrow keys and the zoom slider all move the same crop; the result is always 1600 × 900.
 */
export function CoverEditor({ cover, headline, dek, onChange, onBusy }: {
  cover: string; headline: string; dek: string
  /** Called with the finished 1600 × 900 picture whenever the crop comes to rest. */
  onChange: (cover: string) => void
  onBusy: (busy: boolean) => void
}) {
  const en = useLang() === 'en'
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const [crop, setCrop] = useState<Crop>({ x: 0.5, y: 0.5, zoom: 1 })
  const [error, setError] = useState('')
  const pendingFile = useRef(0)
  const [opening, setOpening] = useState(false)
  const drag = useRef<{ id: number; x: number; y: number; from: Crop } | null>(null)
  const report = useRef({ onChange, onBusy })
  useEffect(() => { report.current = { onChange, onBusy } })

  // Develop the picture shortly after the crop stops moving.
  useEffect(() => {
    if (!image || opening) return
    report.current.onBusy(true)
    const wait = window.setTimeout(() => {
      try {
        const result = develop(image, crop)
        if (!result.startsWith('data:image/')) throw new Error('Unable to crop')
        report.current.onChange(result)
      } catch {
        report.current.onChange('')
        setError(en ? 'Cropping failed. Choose a different image.' : '裁切失败，请重新选择图片。')
      } finally {
        report.current.onBusy(false)
      }
    }, 180)
    return () => window.clearTimeout(wait)
  }, [image, crop, opening, en])

  const pick = async (file: File | undefined) => {
    if (!file) return
    if (file.size > MAX_BYTES) { setError(en ? 'The picture is larger than 12 MB.' : '图片超过 12 MB。'); return }
    const request = ++pendingFile.current
    setOpening(true)
    report.current.onBusy(true)
    try {
      const next = await open(file)
      if (request !== pendingFile.current) return
      setError('')
      setImage(next)
      setCrop(firstCrop(next.naturalWidth, next.naturalHeight))
    } catch {
      if (request !== pendingFile.current) return
      setError(en ? 'Cannot open the picture. Choose a JPEG, PNG or WebP file.' : '图片无法打开，请选择 JPEG、PNG 或 WebP 文件。')
      if (!image) report.current.onBusy(false)
    } finally {
      if (request === pendingFile.current) setOpening(false)
    }
  }

  const move = (change: Partial<Crop>) => {
    if (image) setCrop((now) => settle(image.naturalWidth, image.naturalHeight, { ...now, ...change }))
  }
  const view = image ? cropRect(image.naturalWidth, image.naturalHeight, crop) : null
  const small = image && view && view.w < COVER.width

  return (
    <div className="cover-editor">
      <input ref={input} id={`${id}-file`} type="file" aria-label={en ? 'Cover picture' : '封面图片'} accept={TYPES.join(',')} className="sr-only" onChange={(event) => { void pick(event.target.files?.[0]); event.target.value = '' }} />
      <div className="cover-tools">
        <button type="button" onClick={() => input.current?.click()}><ImageUp className="h-4 w-4" aria-hidden="true" />{cover ? (en ? 'Choose another picture' : '换一张图') : en ? 'Choose a picture' : '选择图片'}</button>
        <small>{en ? `Every cover is cropped to 16:9 and saved at ${COVER.width} × ${COVER.height}.` : `封面统一裁成 16:9，按 ${COVER.width} × ${COVER.height} 保存。`}</small>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}

      {image && view && (
        <>
          <div
            ref={frame}
            className="crop-frame"
            tabIndex={0}
            role="group"
            aria-label={en ? 'Crop: drag the picture, or use the arrow keys' : '裁切：拖动图片，或用方向键移动'}
            onPointerDown={(event) => {
              drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, from: crop }
              event.currentTarget.setPointerCapture(event.pointerId)
            }}
            onPointerMove={(event) => {
              const start = drag.current
              const box = frame.current
              if (!start || start.id !== event.pointerId || !box) return
              const scale = view.w / box.clientWidth
              move({ x: start.from.x - ((event.clientX - start.x) * scale) / image.naturalWidth, y: start.from.y - ((event.clientY - start.y) * scale) / image.naturalHeight })
            }}
            onPointerUp={() => { drag.current = null }}
            onPointerCancel={() => { drag.current = null }}
            onKeyDown={(event) => {
              const step = event.shiftKey ? 0.05 : 0.01
              const by: Record<string, Partial<Crop>> = {
                ArrowLeft: { x: crop.x - step }, ArrowRight: { x: crop.x + step }, ArrowUp: { y: crop.y - step }, ArrowDown: { y: crop.y + step },
                '+': { zoom: crop.zoom + 0.1 }, '=': { zoom: crop.zoom + 0.1 }, '-': { zoom: crop.zoom - 0.1 },
              }
              const change = by[event.key]
              if (change) { event.preventDefault(); move(change) }
            }}
          >
            <img src={image.src} alt="" draggable={false} style={{
              width: `${(image.naturalWidth / view.w) * 100}%`,
              left: `${(-view.x / view.w) * 100}%`,
              top: `${(-view.y / view.h) * 100}%`,
            }} />
            <span className="crop-hint" aria-hidden="true"><Move className="h-4 w-4" />{en ? 'Drag to place' : '拖动来取景'}</span>
          </div>
          <label className="crop-zoom" htmlFor={`${id}-zoom`}>{en ? 'Zoom' : '放大'}
            <input id={`${id}-zoom`} type="range" min={1} max={MAX_ZOOM} step={0.01} value={crop.zoom} onChange={(event) => move({ zoom: Number(event.target.value) })} />
          </label>
          {small && <p className="crop-small" role="status">{en
            ? `This part of the picture is ${Math.round(view.w)} px wide, so it will look soft. ${COVER.width} px or more is better.`
            : `这一块只有 ${Math.round(view.w)} 像素宽，显示会发虚。最好不小于 ${COVER.width} 像素。`}</p>}
        </>
      )}

      {cover && (
        <figure className="slide-preview">
          <figcaption>{en ? 'How it will look' : '首页上的样子'}</figcaption>
          <div className="preview-pair">
            {(['wide', 'phone'] as const).map((size) => (
              <div key={size} className="news-slide" data-size={size}>
                <NewsImage src={cover} alt="" />
                <span className="news-words"><strong>{headline || (en ? 'Headline' : '标题')}</strong><span className="news-dek">{dek}</span></span>
              </div>
            ))}
          </div>
        </figure>
      )}
    </div>
  )
}
