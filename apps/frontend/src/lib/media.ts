import { api } from '@/lib/api'

export interface ImagePreparation {
  /** 最长边上限；默认 1800px，头像/横幅可以传更小值。 */
  maxEdge?: number
  /** WebP 质量，0–1；默认 0.85。 */
  quality?: number
  /** 小于这个字节数直接上传原图，避免小图被二次编码反而变大。 */
  minBytes?: number
}

const COMPRESSIBLE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

/** 后端单张图片上限；压缩后仍超过就不要再发请求。 */
export const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024
/** 原图上限放宽到 25MB：手机原相机照片常见 6–12MB，先压缩再上传才有意义。 */
export const MAX_IMAGE_SOURCE_BYTES = 25 * 1024 * 1024

/**
 * 上传前在浏览器里等比缩小并转 WebP。
 *
 * 线上真实情况：1920×1080、2.3 MB 的 PNG 被当作 44×44 头像原样上传，
 * 列表页每出现一次就下载 2.3 MB。服务端虽然能生成缩略图，但原图仍然
 * 占存储、弱网上传也慢；能在客户端先压到几十 KB，就没必要把原图送上去。
 *
 * GIF 不动（会丢帧）；解码失败、浏览器不支持 canvas 时也原样返回，
 * 压缩只是优化，不能阻断用户上传。
 */
export async function prepareImageForUpload(
  file: File,
  { maxEdge = 1800, quality = 0.85, minBytes = 400_000 }: ImagePreparation = {},
): Promise<File> {
  if (!COMPRESSIBLE_TYPES.has(file.type) || file.size <= minBytes) return file
  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') return file

  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    return file
  }

  try {
    const longest = Math.max(bitmap.width, bitmap.height)
    if (longest <= 0) return file
    const scale = Math.min(1, maxEdge / longest)
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) return file
    context.drawImage(bitmap, 0, 0, width, height)

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, 'image/webp', quality)
    })
    if (!blob || blob.size >= file.size) return file

    const ext = blob.type === 'image/webp' ? 'webp' : blob.type === 'image/jpeg' ? 'jpg' : 'png'
    const stem = file.name.replace(/\.[^.]+$/, '') || 'image'
    return new File([blob], `${stem}.${ext}`, {
      type: blob.type,
      lastModified: file.lastModified,
    })
  } catch {
    return file
  } finally {
    bitmap.close()
  }
}

/**
 * 站内媒体图片的小尺寸地址。只改 `/api/media/images/` 这类能力 URL；
 * 外部图床、`/covers/` 静态封面和已经是缩略图的地址保持原样。
 */
export function mediaThumb(url: string | null | undefined, width: number): string | undefined {
  if (!url) return undefined
  const marker = '/api/media/images/'
  const markerIndex = url.indexOf(marker)
  if (markerIndex < 0) return url
  const hashIndex = url.indexOf('#', markerIndex)
  const hash = hashIndex >= 0 ? url.slice(hashIndex) : ''
  const withoutHash = hashIndex >= 0 ? url.slice(0, hashIndex) : url
  const queryIndex = withoutHash.indexOf('?', markerIndex)
  const path = queryIndex >= 0 ? withoutHash.slice(0, queryIndex) : withoutHash
  // 缩略图只取首帧，动图会变成静止图；GIF 保持原地址。
  if (/\.gif$/i.test(path)) return url
  const params = new URLSearchParams(queryIndex >= 0 ? withoutHash.slice(queryIndex + 1) : '')
  params.set('w', String(width))
  return `${path}?${params.toString()}${hash}`
}


const INLINE_DATA_IMAGE_RE = /!\[([^\]]*)\]\(data:image\/[^;)]+;base64,[^)]+\)/g

/**
 * 旧版本机草稿可能缓存了 PDF/Word 导入时的 base64 图片（几十万字，编辑器里
 * 只剩一屏编码、找不到正文）。本机草稿无法像云端稿一样由服务端落媒体库，
 * 恢复前把这类图片折成一句可读提示，保住正文；图片可重新导入或单独上传。
 */
export function stripInlineDataImages(markdown: string): string {
  if (!markdown || !markdown.includes('data:image/')) return markdown
  return markdown.replace(INLINE_DATA_IMAGE_RE, (_match, alt: string) => {
    const label = (alt || '未命名').replaceAll('[', '').replaceAll(']', '').trim().slice(0, 40) || '未命名'
    return `*[旧草稿中的图片「${label}」已省略，请重新导入文件或重新上传图片]*`
  })
}

/** 上传正文图片；返回可直接插进 Markdown 的站内短链。 */
export async function uploadMediaImage(
  file: File,
  purpose: 'submission' | 'forum' | 'note' | 'feedback' | 'shop' = 'submission',
  preparation: ImagePreparation | false = {},
): Promise<string> {
  if (file.size > MAX_IMAGE_SOURCE_BYTES) {
    throw new Error('原图不能超过 25MB')
  }
  const prepared = preparation === false ? file : await prepareImageForUpload(file, preparation)
  if (prepared.size > MAX_IMAGE_UPLOAD_BYTES) {
    throw new Error('图片压缩后仍超过 5MB，请换一张更小的图')
  }
  const form = new FormData()
  form.append('file', prepared, prepared.name)
  const { data } = await api.post<{ url: string }>(`/media/images?purpose=${purpose}`, form, {
    headers: { 'Content-Type': 'multipart/form-data' },
    // 手机弱网传 5MB 图片超过全局 10 秒很常见，不要把它当成“文件太大”。
    timeout: 60_000,
  })
  return data.url
}
