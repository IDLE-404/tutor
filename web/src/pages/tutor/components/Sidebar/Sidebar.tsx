import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { FiCheck, FiEdit, FiTrash2, FiX } from 'react-icons/fi'
import LangSwitch from '@/components/LangSwitch/LangSwitch'
import Logo from '@/components/Logo/Logo'
import { useI18n } from '@/shared/i18n/I18nContext'
import type { ChatSummary, Health } from '@/shared/tutor/api'
import styles from './Sidebar.module.css'

type Props = {
  open: boolean
  onClose: () => void
  onNew: () => void
  onOpen: (id: string) => void
  onDelete: (id: string) => void
  chats: ChatSummary[]
  activeId: string | null
  health: Health | null
}

const Sidebar = ({ open, onClose, onNew, onOpen, onDelete, chats, activeId, health }: Props) => {
  const { t } = useI18n()

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const status = !health ? 'checking' : !health.backend ? 'down' : health.tutor ? 'online' : 'offline'
  const statusText =
    status === 'checking' ? t.tutor.checking : status === 'down' ? t.tutor.backendDown : status === 'online' ? t.tutor.online : t.tutor.offline

  return (
    <>
      <div className={`${styles.scrim} ${open ? styles.scrimOn : ''}`} onClick={onClose} aria-hidden />
      <aside className={`${styles.side} ${open ? styles.open : ''}`}>
        <div className={styles.top}>
          <Link to="/">
            <Logo />
          </Link>
          <button className={styles.close} onClick={onClose} aria-label={t.common.close}>
            <FiX />
          </button>
        </div>

        <button type="button" className={styles.item} onClick={onNew}>
          <FiEdit /> {t.tutor.newChat}
        </button>

        <nav className={styles.history} aria-label={t.tutor.history}>
          <h3>{t.tutor.history}</h3>
          {chats.length === 0 && <p className={styles.empty}>{t.tutor.emptyHistory}</p>}
          {chats.map((c) => (
            <div key={c.id} className={`${styles.row} ${c.id === activeId ? styles.active : ''}`}>
              <button type="button" className={styles.title} onClick={() => onOpen(c.id)} title={c.title}>
                {c.solved && (
                  <span className={styles.solved}>
                    <FiCheck />
                  </span>
                )}
                <span>{c.title}</span>
              </button>
              <button type="button" className={styles.del} onClick={() => onDelete(c.id)} aria-label={`${t.tutor.delete}: ${c.title}`}>
                <FiTrash2 />
              </button>
            </div>
          ))}
        </nav>

        <div className={styles.foot}>
          <div className={`${styles.health} ${styles[status]}`}>
            <i />
            {statusText}
          </div>
          <LangSwitch />
        </div>
      </aside>
    </>
  )
}

export default Sidebar
