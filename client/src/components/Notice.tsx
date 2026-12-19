import type { ReactNode } from 'react'
import styles from './Notice.module.css'

export type NoticeTone = 'info' | 'error' | 'dark'

interface NoticeProps {
  tone?: NoticeTone
  title: string
  children?: ReactNode
  /** Buttons or links shown under the text. */
  actions?: ReactNode
}

/** A short message block. Errors use ink (never a risk colour), so a failure is not read as a hazard level. */
export function Notice({ tone = 'info', title, children, actions }: NoticeProps) {
  return (
    <div className={`${styles.notice} ${styles[tone]}`} role={tone === 'error' ? 'alert' : undefined}>
      <strong className={styles.title}>{title}</strong>
      {children ? <div>{children}</div> : null}
      {actions ? <div className={styles.actions}>{actions}</div> : null}
    </div>
  )
}
