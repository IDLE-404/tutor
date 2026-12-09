import { THREAD_PATH as PATH } from '@/shared/brand/thread'
import styles from './Preloader.module.css'

type Props = { progress: number; leaving: boolean; label: string }

/**
 * Экран загрузки hero: клубок нити распутывается ровно настолько, насколько загружены
 * картинки и шрифты. Когда всё готово, экран уезжает вверх и открывает сцену.
 */
const Preloader = ({ progress, leaving, label }: Props) => {
  const pct = Math.round(progress * 100)
  return (
    <div className={`${styles.loader} ${leaving ? styles.leaving : ''}`} role="status" aria-live="polite" aria-label={`${label} ${pct}%`}>
      <div className={styles.inner}>
        <svg className={styles.thread} viewBox="0 0 600 120" aria-hidden>
          <path className={styles.ghost} d={PATH} pathLength={1} />
          <path className={styles.live} d={PATH} pathLength={1} style={{ strokeDashoffset: 1 - progress }} />
        </svg>
        <div className={`${styles.meta} mono`}>
          <span>{label}</span>
          <b>{String(pct).padStart(2, '0')}%</b>
        </div>
      </div>
    </div>
  )
}

export default Preloader
