import circuit from '@/assets/img/card-circuit.webp'
import compass from '@/assets/img/card-compass.webp'
import flask from '@/assets/img/card-flask2.webp'
import pendulum from '@/assets/img/card-pendulum.webp'
import type { Subject } from '@/shared/tutor/types'

/** Иконки предметов — те же фотографии из Flow, обрезанные в кружок. */
export const SUBJECT_ICONS: Record<Subject, string> = {
  math: compass,
  physics: pendulum,
  chemistry: flask,
  informatics: circuit,
}
