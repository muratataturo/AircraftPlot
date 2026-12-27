import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { solve, type Inputs, standard } from '../src/creative/volume/flutter/solve'

test('reduced flutter solver matches independent pressure scans and follows design changes', () => {
  const dir = '../examples/volume/flutter/'
  const report = JSON.parse(readFileSync(dir + 'study.json', 'utf8'))
  const b = gunzipSync(readFileSync(dir + 'design.bin.gz'))
  const data = new Float64Array(Uint8Array.from(b).buffer)
  const base = solve(data, standard)
  expect(base.pressurePa).toBeCloseTo(report.analysis.neutral[0].pressurePa, 6)
  expect(base.frequencyHz).toBeCloseTo(report.analysis.neutral[0].frequencyHz, 8)
  for (const row of report.design.checks) {
    const out = solve(data, row.inputs)
    for (const key of ['massKg', 'firstHz', 'frequencyHz', 'pressurePa'] as const)
      expect(Math.abs(out[key] / row[key] - 1)).toBeLessThan(1e-8)
  }
  const grid = [0.9, 0.95, 1, 1.05, 1.1]
  for (const a of grid)
    for (const b of grid)
      for (const c of grid)
        for (const d of [0, 0.01, 0.02]) {
          const result = solve(data, [a, b, c, d])
          if (!(result.mac > 0.98 && result.slope > 0 && result.residual < 1e-9))
            throw Error('Invalid local crossing ' + [a, b, c, d].join(','))
        }
  for (const input of [
    [1, 1, 1, 0.03],
    [0.85, 1, 1, 0],
    [1, Number.NaN, 1, 0],
    [1, 1, 1.11, 0],
  ])
    expect(() => solve(data, input as Inputs)).toThrow()
  expect(() => solve(data.subarray(2), standard)).toThrow()
})
