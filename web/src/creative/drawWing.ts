import { diverging, parts, range, spectrum, type Field, type Wing } from './wingModel'

export type View = {
  yaw: number
  pitch: number
  zoom: number
  center: number
  field: Field
  skin: boolean
  bars: boolean
  outline: boolean
  scale: number
}

function colorMap(stops: string[]) {
  const colors = stops.map((s) => parseInt(s.slice(1), 16))
  return Array.from({ length: 256 }, (_, idx) => {
    const t = (idx * (stops.length - 1)) / 255,
      i = Math.min(stops.length - 2, Math.floor(t))
    const channel = (s: number) =>
      ((colors[i] >> s) & 255) * (1 - t + i) + ((colors[i + 1] >> s) & 255) * (t - i)
    return [channel(16), channel(8), channel(0)]
  })
}
const scalar = colorMap(spectrum),
  signed = colorMap(diverging),
  components = parts.map((s) => colorMap([s, s])[0])

// Depth-tested rasterisation and element picking also work on devices without WebGL.
export function drawWing(canvas: HTMLCanvasElement, m: Wing, view: View, selection: number) {
  // Use one raster backend for the projected outline and the CPU depth buffer.
  // A GPU to CPU switch on pixel reads otherwise perturbs repeat camera views.
  const g = canvas.getContext('2d', { willReadFrequently: true })!
  const w = canvas.width,
    h = canvas.height
  const pixels = g.createImageData(w, h),
    data = pixels.data
  const depth = new Float32Array(w * h).fill(-Infinity),
    ids = new Int32Array(w * h).fill(-1)
  const { x, u, at, cells, meta, group } = m
  const { yaw, pitch, field, scale, zoom, center } = view
  const ca = Math.cos(yaw),
    sa = Math.sin(yaw),
    ce = Math.cos(pitch),
    se = Math.sin(pitch)
  const px = new Float64Array(meta.points),
    py = new Float64Array(meta.points),
    pz = new Float64Array(meta.points)
  const rx = new Float64Array(meta.active),
    ry = new Float64Array(meta.active)
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity
  for (let i = 0, j = 0; i < meta.points; i++, j += 3) {
    const a = x[j] + u[j] * scale,
      b = x[j + 1] + u[j + 1] * scale,
      c = x[j + 2] + u[j + 2] * scale
    px[i] = sa * a + ca * b
    py[i] = se * (ca * a - sa * b) - ce * c
    pz[i] = ce * (ca * a - sa * b) + se * c
    if (i < meta.active) {
      rx[i] = sa * x[j] + ca * x[j + 1]
      ry[i] = se * (ca * x[j] - sa * x[j + 1]) - ce * x[j + 2]
      left = Math.min(left, px[i], rx[i])
      right = Math.max(right, px[i], rx[i])
      top = Math.min(top, py[i], ry[i])
      bottom = Math.max(bottom, py[i], ry[i])
    }
  }
  const factor = 0.92 * Math.min(w / (right - left), h / (bottom - top)) * zoom
  const offsetX = w / 2 - ((left + right) / 2) * factor
  const offsetY = h / 2 - ((top + bottom) / 2) * factor
  // Focus the zoom by span station without coupling it to camera orientation.
  let dx = 0,
    dy = 0,
    count = 0
  for (let i = 0; i < meta.points; i++) {
    px[i] = px[i] * factor + offsetX
    py[i] = py[i] * factor + offsetY
    pz[i] *= factor
    if (i < meta.active && Math.abs(x[i * 3 + 1] / 29.242 - center) < 0.025) {
      dx += w / 2 - px[i]
      dy += h / 2 - py[i]
      count++
    }
  }
  const shift = (zoom - 1) / zoom / Math.max(count, 1)
  dx *= shift
  dy *= shift
  for (let i = 0; i < meta.points; i++) {
    px[i] += dx
    py[i] += dy
    if (i < meta.active) {
      rx[i] = rx[i] * factor + offsetX + dx
      ry[i] = ry[i] * factor + offsetY + dy
    }
  }
  let red = 0,
    green = 0,
    blue = 0
  function pixel(idx: number, z: number, id: number, light: number) {
    if (z < depth[idx]) return
    depth[idx] = z
    ids[idx] = id
    const p = idx * 4
    data[p] = red * light
    data[p + 1] = green * light
    data[p + 2] = blue * light
    data[p + 3] = 255
  }
  function face(id: number, a: number, b: number, c: number) {
    const ax = px[a],
      ay = py[a],
      az = pz[a]
    const bx = px[b] - ax,
      by = py[b] - ay,
      bz = pz[b] - az
    const cx = px[c] - ax,
      cy = py[c] - ay,
      cz = pz[c] - az
    const nx = by * cz - bz * cy,
      ny = bz * cx - bx * cz,
      nz = bx * cy - by * cx
    if (Math.abs(nz) < 0.001) return
    const x0 = Math.max(0, Math.ceil(Math.min(ax, px[b], px[c]))),
      x1 = Math.min(w - 1, Math.floor(Math.max(ax, px[b], px[c])))
    const y0 = Math.max(0, Math.ceil(Math.min(ay, py[b], py[c]))),
      y1 = Math.min(h - 1, Math.floor(Math.max(ay, py[b], py[c])))
    if (x0 > x1 || y0 > y1) return
    const light =
      id === selection
        ? 1
        : 0.69 +
          (0.37 * Math.abs(0.2 * nx - 0.42 * ny + 0.88 * nz)) /
            Math.sqrt(nx * nx + ny * ny + nz * nz)
    const s = cy / nz,
      t = -by / nz
    for (let row = y0; row <= y1; row++) {
      let f = (x0 - ax) * s - ((row - ay) * cx) / nz
      let d = ((row - ay) * bx) / nz + (x0 - ax) * t
      for (let col = x0; col <= x1; col++, f += s, d += t)
        if (f >= 0 && d >= 0 && f + d <= 1) pixel(row * w + col, az + f * bz + d * cz, id, light)
    }
  }
  function edge(id: number, a: number, b: number, bar: boolean) {
    const ax = px[a],
      ay = py[a],
      az = pz[a],
      vx = px[b] - ax,
      vy = py[b] - ay,
      vz = pz[b] - az
    const n = Math.ceil(Math.max(Math.abs(vx), Math.abs(vy))) || 1
    const bold = id === selection || (bar && field === 'beam')
    const extra = bold ? 1 : 0
    const bias = bar ? 1.2 : 0.25
    const light = id === selection ? 1 : bar ? 0.97 : 0.62
    for (let step = 0; step <= n; step++) {
      const t = step / n,
        xx = Math.round(ax + vx * t),
        yy = Math.round(ay + vy * t)
      for (let i = yy - extra; i <= yy + extra; i++)
        for (let j = xx - extra; j <= xx + extra; j++)
          if (i >= 0 && j >= 0 && i < h && j < w) pixel(i * w + j, az + vz * t + bias, id, light)
    }
  }
  const { limit } = range(field, meta)
  const values = field === 'component' ? null : m[field]
  for (let id = 0; id < at.length; id++) {
    const k = at[id],
      n = cells[k],
      bar = n === 2
    if (
      bar
        ? field === 'shell' || (!view.bars && field !== 'beam')
        : field === 'beam' || (!view.skin && group[id] === 0)
    )
      continue
    const j = k + 1,
      a = cells[j],
      b = cells[j + 1],
      c = cells[j + 2],
      d = cells[j + 3]
    const v = values ? values[id] / limit : 0
    const color =
      field === 'component'
        ? components[group[id]]
        : field === 'beam'
          ? signed[Math.round(Math.min(1, Math.max(0, 0.5 + v * 0.5)) * 255)]
          : scalar[Math.round(Math.min(1, Math.max(0, v)) * 255)]
    red = id === selection ? 255 : color[0]
    green = id === selection ? 255 : color[1]
    blue = id === selection ? 255 : color[2]
    if (!bar) {
      face(id, a, b, c)
      if (n === 4) face(id, a, c, d)
    }
    edge(id, a, b, bar)
    if (!bar) {
      edge(id, b, c, false)
      if (n === 4) edge(id, c, d, false)
      edge(id, n === 4 ? d : c, a, false)
    }
  }
  g.putImageData(pixels, 0, 0)
  if (view.outline && scale > 0) {
    g.beginPath()
    for (const [a, b] of m.rim) {
      g.moveTo(rx[a], ry[a])
      g.lineTo(rx[b], ry[b])
    }
    g.lineWidth = Math.max(1.5, w / 820)
    g.strokeStyle = 'rgba(223,241,255,.65)'
    g.stroke()
  }
  return ids
}
