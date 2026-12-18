import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronDown, CodeXml, Copy, Download, Globe, Link2, X } from 'lucide-react'

export type Locale = 'ja' | 'en'
export type Translator = (ja: string, en: string) => string

export const query = new URLSearchParams(window.location.search)
export const clamp = (x: number, low: number, high: number) => Math.max(low, Math.min(high, x))

export function useLanguage() {
  const [lang, set] = useState<Locale>(() =>
    query.get('lang') === 'ja' ||
    (query.get('lang') !== 'en' && navigator.language.startsWith('ja'))
      ? 'ja'
      : 'en',
  )
  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])
  const t: Translator = (ja, en) => (lang === 'ja' ? ja : en)
  return { lang, t, toggle: () => set(lang === 'ja' ? 'en' : 'ja') }
}
export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 10000)
}
export function csv(data: (string | number)[][], name: string) {
  const encode = (v: string | number) => '"' + String(v).replaceAll('"', '""') + '"'
  download(
    new Blob(['\ufeff', data.map((row) => row.map(encode).join(',')).join('\r\n') + '\r\n'], {
      type: 'text/csv;charset=utf-8',
    }),
    name + '.csv',
  )
}

export function IconButton({
  title,
  children,
  className = '',
  ...props
}: React.ComponentProps<'button'> & { title: string }) {
  return (
    <button
      type="button"
      className={'icon-button ' + className}
      aria-label={title}
      title={title}
      {...props}
    >
      {children}
    </button>
  )
}

export function Dialog({
  title,
  close,
  children,
  t,
}: {
  title: string
  close: () => void
  children: ReactNode
  t: Translator
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="dialog-content">
        <header>
          <h2 id={id}>{title}</h2>
          <IconButton title={t('閉じる', 'Close')} onClick={close}>
            <X />
          </IconButton>
        </header>
        {children}
      </div>
    </dialog>
  )
}

function Share({ href, t, close }: { href: string; t: Translator; close: () => void }) {
  const [status, set] = useState<'ready' | 'copied' | 'manual'>('ready')
  const field = useRef<HTMLInputElement>(null)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(href)
      set('copied')
    } catch {
      field.current?.select()
      set('manual')
    }
  }
  return (
    <Dialog title={t('リンクを共有', 'Share link')} close={close} t={t}>
      <p>
        {t(
          'このURLを開くと、現在の設定を再現できます。',
          'Open this URL to restore the current settings.',
        )}
      </p>
      <div className="share-row">
        <input
          ref={field}
          readOnly
          aria-label="URL"
          onFocus={(e) => e.target.select()}
          value={href}
        />
        <button className="primary" onClick={copy}>
          {status === 'copied' ? (
            <>
              <Check />
              {t('コピー済み', 'Copied')}
            </>
          ) : (
            <>
              <Copy />
              {t('コピー', 'Copy')}
            </>
          )}
        </button>
      </div>
      {status === 'manual' && (
        <p role="status">
          {t('選択したURLを手動でコピーしてください。', 'Copy the selected URL manually.')}
        </p>
      )}
    </Dialog>
  )
}

type Action = { label: string; icon: ReactNode; run: () => void }

export function Tools({
  t,
  toggle,
  repo,
  href,
  actions,
  children,
}: {
  t: Translator
  toggle: () => void
  repo: string
  href: () => string
  actions: Action[]
  children?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const [share, setShare] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  const toggleRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        toggleRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', key)
    }
  }, [open])
  return (
    <div className="tools">
      {children}
      <button
        className="language"
        aria-label={t('EN · Switch to English', '日本語に切り替え')}
        onClick={toggle}
      >
        <Globe />
        {t('EN', '日本語')}
      </button>
      <a
        href={'https://github.com/muratataturo/' + repo}
        className="github"
        title="GitHub"
        aria-label="GitHub"
        target="_blank"
        rel="noreferrer"
      >
        <CodeXml />
        <span>GitHub</span>
      </a>
      <i className="toolbar-divider" />
      <IconButton title={t('リンクを共有', 'Share link')} onClick={() => setShare(href())}>
        <Link2 />
      </IconButton>
      <div
        className="actions"
        ref={ref}
        onBlur={(e) => {
          if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false)
        }}
      >
        <button
          ref={toggleRef}
          className="primary export"
          aria-expanded={open}
          aria-label={t('書き出し', 'Export')}
          onClick={() => setOpen(!open)}
        >
          <Download />
          <span>{t('書き出し', 'Export')}</span>
          <ChevronDown size={14} />
        </button>
        {open && (
          <div className="dropdown">
            {actions.map((a) => (
              <button
                key={a.label}
                onClick={() => {
                  setOpen(false)
                  toggleRef.current?.focus()
                  a.run()
                }}
              >
                {a.icon}
                {a.label}
              </button>
            ))}
          </div>
        )}
      </div>
      {share && <Share t={t} href={share} close={() => setShare('')} />}
    </div>
  )
}

type FieldProps = {
  name: string
  label: string
  unit?: string
  value: number
  min: number
  max: number
  step: number
  digits?: number
  onChange: (n: number) => void
  t: Translator
}
export function Field({
  name,
  label,
  unit = '',
  value,
  min,
  max,
  step,
  digits = 1,
  onChange,
  t,
}: FieldProps) {
  const [draft, setDraft] = useState<string | null>(null)
  const id = useId()
  const parsed = Number(draft)
  const valid =
    draft !== null &&
    draft.trim() !== '' &&
    Number.isFinite(parsed) &&
    parsed >= min &&
    parsed <= max &&
    Math.abs(parsed - Number(parsed.toFixed(digits))) < 1e-8
  return (
    <div className="field" data-field={name}>
      <div className="field-line">
        <label htmlFor={id}>{label}</label>
        <div className="number-block">
          <input
            id={id}
            type="number"
            value={draft ?? value.toFixed(digits)}
            aria-invalid={draft !== null && !valid}
            min={min}
            max={max}
            step={10 ** -digits}
            inputMode="decimal"
            onChange={(e) => {
              const s = e.target.value,
                n = Number(s)
              setDraft(s)
              if (
                s !== '' &&
                Number.isFinite(n) &&
                n >= min &&
                n <= max &&
                Math.abs(n - Number(n.toFixed(digits))) < 1e-8
              )
                onChange(n)
            }}
            onBlur={() => setDraft(null)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
            }}
            title={min + ' – ' + max + ' ' + unit}
          />
          {unit && <span>{unit}</span>}
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label + t('の調整', ' slider')}
        aria-valuetext={value.toFixed(digits) + ' ' + unit}
        style={{ '--pct': ((value - min) / (max - min)) * 100 + '%' } as React.CSSProperties}
        onChange={(e) => {
          setDraft(null)
          onChange(Number(e.target.value))
        }}
      />
      {draft !== null && !valid && (
        <small role="alert">
          {min} – {max} {unit} {t('の範囲で入力', 'allowed')} · {t('小数桁', 'Decimals')} {digits}
        </small>
      )}
    </div>
  )
}
