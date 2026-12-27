// Start one worker at a time. Cancellation propagates to geometry loading,
// CFD, the solid solve, and mesh motion. No partial loads leave this loop.
export function task<T>(
  signal: AbortSignal,
  create: () => Worker,
  input: unknown,
  read: (reply: unknown) => T | undefined,
) {
  return new Promise<T>((resolve, reject) => {
    if (signal.aborted) {
      reject(Error('Stopped'))
      return
    }
    const worker = create()
    const done = () => {
      signal.removeEventListener('abort', abort)
      worker.terminate()
    }
    const abort = () => {
      done()
      reject(Error('Stopped'))
    }
    signal.addEventListener('abort', abort, { once: true })
    worker.onerror = () => {
      done()
      reject(Error('Worker'))
    }
    worker.onmessage = (event) => {
      try {
        const result = read(event.data)
        if (result !== undefined) {
          done()
          resolve(result)
        }
      } catch (error) {
        done()
        reject(error)
      }
    }
    worker.postMessage(input)
  })
}
