import type { AnchorHTMLAttributes, ButtonHTMLAttributes } from 'react'
import { Link } from 'react-router-dom'
import styles from './Button.module.css'

type Variant = 'primary' | 'ghost' | 'outline'
type Size = 'md' | 'sm'

type Common = { variant?: Variant; size?: Size; className?: string }

const cls = ({ variant = 'primary', size = 'md', className = '' }: Common) =>
  `${styles.button} ${styles[variant]} ${size === 'sm' ? styles.sm : ''} ${className}`

/** Пилюля xAI: чёрная — главное действие, остальное ghost или outline. */
const Button = ({ variant, size, className, ...props }: Common & ButtonHTMLAttributes<HTMLButtonElement>) => {
  return <button className={cls({ variant, size, className })} {...props} />
}

export const ButtonLink = ({
  variant,
  size,
  className,
  to,
  ...props
}: Common & { to: string } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'>) => {
  if (to.startsWith('#') || to.startsWith('/#')) return <a href={to} className={cls({ variant, size, className })} {...props} />
  return <Link to={to} className={cls({ variant, size, className })} {...props} />
}

export default Button
