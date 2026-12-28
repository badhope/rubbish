/** Where the picture sits behind a fixed 16:9 window. x and y are the window's centre, as shares of the picture. */
export interface Crop { x: number; y: number; zoom: number }

export const MAX_ZOOM = 4

/** The part of the picture inside the window, in picture pixels. zoom 1 is the largest 16:9 area that fits. */
export function cropRect(width: number, height: number, crop: Crop, ratio = 16 / 9) {
  const full = width / height > ratio ? { w: height * ratio, h: height } : { w: width, h: width / ratio }
  const w = full.w / crop.zoom
  const h = full.h / crop.zoom
  return { x: crop.x * width - w / 2, y: crop.y * height - h / 2, w, h }
}

/** Keeps the window inside the picture, so a cover never has an empty edge. */
export function settle(width: number, height: number, crop: Crop): Crop {
  const zoom = Math.min(MAX_ZOOM, Math.max(1, crop.zoom))
  const { w, h } = cropRect(width, height, { ...crop, zoom })
  const inside = (value: number, half: number) => Math.min(1 - half, Math.max(half, value))
  return { zoom, x: inside(crop.x, w / width / 2), y: inside(crop.y, h / height / 2) }
}

/** A portrait usually has its subject in the upper half, so the first proposal looks a little above the middle. */
export const firstCrop = (width: number, height: number): Crop => settle(width, height, { x: 0.5, y: height > width ? 0.36 : 0.5, zoom: 1 })
