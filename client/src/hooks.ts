import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import { ApiError, checkSlug, isAbort, type UploadOptions } from './api.ts'

/** Accepts a file dropped anywhere in the window. Returns true while one is being dragged over. */
export function useWindowDrop(onFile: (file: File, count: number) => void, enabled: boolean): boolean {
  const [over, setOver] = useState(false)
  const handle = useEffectEvent(onFile)
  useEffect(() => {
    if (!enabled) return
    let depth = 0
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth++
      setOver(true)
    }
    const move = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
    }
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return
      depth = Math.max(0, depth - 1)
      if (depth === 0) setOver(false)
    }
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth = 0
      setOver(false)
      const files = e.dataTransfer?.files
      if (files?.[0]) handle(files[0], files.length)
    }
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragover', move)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragover', move)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
      setOver(false)
    }
  }, [enabled])
  return over
}

export type SlugState = 'idle' | 'checking' | 'free' | 'taken' | 'unknown'

/** Live availability for a link name. `current` is the page's own name, which is always fine. */
export function useSlugCheck(slug: string, current = ''): { state: SlugState; reason: string } {
  const [result, setResult] = useState({ slug: '', state: 'idle' as SlugState, reason: '' })
  const idle = slug === '' || slug === current
  useEffect(() => {
    if (idle) return
    const abort = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const { available, reason } = await checkSlug(slug, abort.signal)
        setResult({ slug, state: available ? 'free' : 'taken', reason: reason ?? '' })
      } catch (e) {
        if (!isAbort(e)) setResult({ slug, state: 'unknown', reason: '' })
      }
    }, 250)
    return () => {
      clearTimeout(timer)
      abort.abort()
    }
  }, [slug, idle])
  if (idle) return { state: 'idle', reason: '' }
  return result.slug === slug ? result : { state: 'checking', reason: '' }
}

/** Runs one upload at a time. `progress` is null when idle, else 0 to 1. */
export function useUpload() {
  const [progress, setProgress] = useState<number | null>(null)
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])
  const run = useCallback(async <T,>(job: (opts: UploadOptions) => Promise<T>): Promise<T> => {
    const controller = new AbortController()
    abort.current = controller
    setProgress(0)
    try {
      return await job({ onProgress: setProgress, signal: controller.signal })
    } finally {
      setProgress(null)
    }
  }, [])
  const cancel = useCallback(() => abort.current?.abort(), [])
  return { progress, run, cancel }
}

export const isConflict = (e: unknown) => e instanceof ApiError && e.status === 409
