import { useEffect, useState } from 'react'

export type Artifact = { file: string; bytes: number; sha256: string }
type Folder =
  | 's10'
  | 'wake'
  | 'balance'
  | 'placement'
  | 'pressure'
  | 'quadratic'
  | 'airframes'
  | 'refined'
  | 'examples/quadratic'

export async function readArtifact(folder: Folder, spec: Artifact, signal: AbortSignal) {
  if (!/^[a-z0-9][a-z0-9_.-]*$/i.test(spec.file)) throw Error('file')
  const res = await fetch('./' + folder + '/' + spec.file + '?v=' + spec.sha256.slice(0, 12), {
    signal,
  })
  if (!res.ok) throw Error('fetch')
  const bytes = await res.arrayBuffer()
  if (bytes.byteLength !== spec.bytes) throw Error('length')
  const sha = await crypto.subtle.digest('SHA-256', bytes)
  const text = Array.from(new Uint8Array(sha), (b) => b.toString(16).padStart(2, '0')).join('')
  if (text !== spec.sha256) throw Error('sha')
  return bytes
}
export function useArtifact(folder: Folder, spec?: Artifact) {
  const [result, set] = useState<{ id: string; bytes?: ArrayBuffer; error?: boolean }>()
  const [n, reload] = useState(0)
  useEffect(() => {
    if (!spec) return
    const ctl = new AbortController()
    void readArtifact(folder, spec, ctl.signal)
      .then((bytes) => {
        if (!ctl.signal.aborted) set({ id: spec.sha256, bytes })
      })
      .catch(() => {
        if (!ctl.signal.aborted) set({ id: spec.sha256, error: true })
      })
    return () => ctl.abort()
  }, [folder, spec, n])
  const visible = result?.id === spec?.sha256 ? result : undefined
  return {
    ...visible,
    retry() {
      set(undefined)
      reload(n + 1)
    },
  }
}
