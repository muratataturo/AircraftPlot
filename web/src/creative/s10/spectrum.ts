import type { Artifact } from '../artifacts'

export const meters = ['camera', 'gyro', 'strain', 'accel'] as const
export type Meter = (typeof meters)[number]
export type WindowSize = 5 | 10 | 20

export type Check = {
  frames: number
  bins: number
  index: number
  peakHz: number
  maxPower: number
  sumPower: number
  powerTimeMoment: number
  powerHzMoment: number
}
export type Group = {
  rate: number
  count: number
  ids: number[]
  missing: number[]
  constant: number[]
  maxGapS: number | null
  events: [number, number, number][]
  field: Artifact
  reference: Record<WindowSize, Check>
}
export type Trace = {
  run: number
  ticks: number
  tick0: number
  qPa: number[]
  timesS: [number, number][]
  groups: Record<Meter, Group>
}
export type Samples = {
  values: Float32Array
  group: Group
  channel: number
  span: WindowSize
}
export type Spectrum = {
  power: Float64Array
  hz: number[]
  count: number
  maxPower: number
  peakFrame: number
  peakBin: number
  peaks: number[]
}

// The radix-two FFT works on a single padded channel. Compute the twiddle
// factors and the bit permutation once for each window length.
function plan(n: number) {
  const reverse = new Uint16Array(n)
  const cos = new Float64Array(n / 2),
    sin = new Float64Array(n / 2)
  for (let i = 0; i < n; i++) reverse[i] = (reverse[i >> 1] >> 1) | ((i & 1) * (n >> 1))
  for (let i = 0; i < n / 2; i++) {
    const theta = (-2 * Math.PI * i) / n
    cos[i] = Math.cos(theta)
    sin[i] = Math.sin(theta)
  }
  const re = new Float64Array(n),
    im = new Float64Array(n)
  return {
    re,
    im,
    reverse,
    fft() {
      for (let size = 2; size <= n; size *= 2) {
        const step = n / size,
          half = size / 2
        for (let start = 0; start < n; start += size) {
          for (let k = 0; k < half; k++) {
            const i = start + k,
              j = i + half,
              w = step * k
            const u = re[j] * cos[w] - im[j] * sin[w]
            const v = im[j] * cos[w] + re[j] * sin[w]
            re[j] = re[i] - u
            im[j] = im[i] - v
            re[i] += u
            im[i] += v
          }
        }
      }
    },
  }
}

export function spectrum({ values, group, channel, span }: Samples): Spectrum {
  const { rate, ids } = group
  const width = ids.length,
    hop = rate / 10,
    n = span * hop
  const count = 1 + values.length / (hop * width) - span
  if (
    ![240, 650, 1000].includes(rate) ||
    ![5, 10, 20].includes(span) ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > 240 ||
    !Number.isInteger(channel) ||
    channel < -1 ||
    channel >= width ||
    width < 1 ||
    width > 32 ||
    values.byteLength !== group.field.bytes
  )
    throw Error('window bounds')
  const nfft = 2 ** Math.ceil(Math.log2(n))
  const first = Math.ceil((4 * nfft) / rate),
    last = Math.floor((60 * nfft) / rate)
  const bins = last - first + 1
  const hz = Array.from({ length: bins }, (_, i) => ((first + i) * rate) / nfft)
  const power = new Float64Array(count * bins)
  const peaks: number[] = []
  const { re, im, reverse, fft } = plan(nfft)
  const start = channel < 0 ? 0 : channel,
    end = channel < 0 ? width : channel + 1
  const taper = new Float64Array(n)
  // Symmetric Hann window with one-sided peak-amplitude normalization.
  for (let i = 0; i < n; i++) taper[i] = (2 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)))) / (n - 1)
  const center = (n - 1) / 2,
    ss = (n * (n * n - 1)) / 12
  let maxPower = 0,
    peakFrame = 0,
    peakBin = 0
  for (let t = 0; t < count; t++) {
    const offset = t * bins
    for (let k = start; k < end; k++) {
      const base = t * width * hop + k
      let mean = 0,
        trend = 0
      for (let i = 0; i < n; i++) {
        const v = values[base + i * width]
        mean += v
        trend += v * (i - center)
      }
      mean /= n
      trend /= ss
      re.fill(0)
      im.fill(0)
      for (let i = 0; i < n; i++) {
        re[reverse[i]] = (values[base + i * width] - mean - trend * (i - center)) * taper[i]
      }
      fft()
      for (let i = first; i <= last; i++) power[offset + i - first] += re[i] * re[i] + im[i] * im[i]
    }
    let peak = 0
    for (let j = 0; j < bins; j++) {
      const v = power[offset + j]
      if (!Number.isFinite(v)) throw Error('nonfinite power')
      if (v > power[offset + peak]) peak = j
      if (v > maxPower) {
        peakBin = j
        peakFrame = t
        maxPower = v
      }
    }
    peaks.push(peak)
  }
  const result = { power, hz, count, maxPower, peakFrame, peakBin, peaks }
  if (channel < 0) verifySpectrum(result, group.reference[span])
  return result
}

export function verifySpectrum(out: Spectrum, expected: Check) {
  const { power, count, hz, peakFrame, peakBin, maxPower } = out
  let sum = 0,
    time = 0,
    freq = 0
  for (let i = 0; i < power.length; i++) {
    const a = power[i]
    sum += a
    time += a * (1 + Math.floor(i / hz.length))
    freq += a * hz[i % hz.length]
  }
  const ok = (v: number, w: number) => Math.abs(v - w) <= 1e-7 * Math.abs(w)
  if (
    expected.frames !== count ||
    expected.bins !== hz.length ||
    expected.index !== peakFrame ||
    !ok(hz[peakBin], expected.peakHz) ||
    !ok(maxPower, expected.maxPower) ||
    !ok(sum, expected.sumPower) ||
    !ok(time, expected.powerTimeMoment) ||
    !ok(freq, expected.powerHzMoment)
  )
    throw Error('spectrum check failed')
}
export function relative(v: number, peak: number) {
  return v > 0 && peak > 0 ? 10 * Math.log10(v / peak) : -Infinity
}
