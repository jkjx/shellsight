import type { ReactNode } from 'react'

interface IconProps {
  size?: number
}

function SvgIcon({
  size = 16,
  children,
}: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  )
}

export function ArrowLeftIcon({ size }: IconProps) {
  return (
    <SvgIcon size={size}>
      <path d="M19 12H5" />
      <path d="m12 5-7 7 7 7" />
    </SvgIcon>
  )
}

export function ArrowRightIcon({ size }: IconProps) {
  return (
    <SvgIcon size={size}>
      <path d="M5 12h14" />
      <path d="m12 5 7 7-7 7" />
    </SvgIcon>
  )
}

export function CloseIcon({ size }: IconProps) {
  return (
    <SvgIcon size={size}>
      <path d="M6 6l12 12" />
      <path d="M18 6 6 18" />
    </SvgIcon>
  )
}

export function ExternalLinkIcon({ size }: IconProps) {
  return (
    <SvgIcon size={size}>
      <path d="M14 5h5v5" />
      <path d="m19 5-8 8" />
      <path d="M19 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h4" />
    </SvgIcon>
  )
}

export function PlusIcon({ size }: IconProps) {
  return (
    <SvgIcon size={size}>
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </SvgIcon>
  )
}

export function RefreshIcon({ size }: IconProps) {
  return (
    <SvgIcon size={size}>
      <path d="M20 11a8 8 0 0 0-14.4-4.8L4 8" />
      <path d="M4 4v4h4" />
      <path d="M4 13a8 8 0 0 0 14.4 4.8L20 16" />
      <path d="M20 20v-4h-4" />
    </SvgIcon>
  )
}
