const DEFAULT_SIDE = 1280
export const THUMBNAIL_SIDE = 256

export type PhotoData = { mime: 'image/jpeg'; data: string }

export async function photoToBase64(file: File, maxSide = DEFAULT_SIDE): Promise<PhotoData> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Não foi possível preparar a foto.')
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const url = canvas.toDataURL('image/jpeg', 0.8)
  return { mime: 'image/jpeg', data: url.slice(url.indexOf(',') + 1) }
}
