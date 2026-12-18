import { download } from './common'

export function snapshot(name: string, dark: boolean) {
  const canvases = Array.from(document.querySelectorAll<HTMLCanvasElement>('.scene canvas'))
  const result = document.createElement('canvas')
  result.width = canvases[0].width
  result.height = canvases[0].height
  const ctx = result.getContext('2d')!
  ctx.fillStyle = dark ? '#162337' : '#edf2f9'
  ctx.fillRect(0, 0, result.width, result.height)
  for (const canvas of canvases) ctx.drawImage(canvas, 0, 0, result.width, result.height)
  result.toBlob((blob) => {
    if (blob) download(blob, name + '.png')
  })
}
