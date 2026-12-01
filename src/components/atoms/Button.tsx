import type { ButtonHTMLAttributes } from 'react'

export function Button(props: ButtonHTMLAttributes<HTMLButtonElement>) {
  const { className, ...rest } = props
  return <button type="button" className={`ui-button${className ? ` ${className}` : ''}`} {...rest} />
}
