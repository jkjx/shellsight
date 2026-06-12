import { useId } from 'react'
import type { Provider, ProviderDefinition } from '@shared/types'

interface Props {
  provider: Provider
  size?: number
}

/** Representative brand color for non-icon uses (dots, accents). */
const COLORS: Record<string, string> = {
  claude: '#d97757', // Anthropic clay
  codex: '#7c78f0', // OpenAI Codex blue-violet
  opencode: '#e6e8ec', // OpenCode is black ink; light for the dark UI
  kilo: '#f0e68c', // Kilo Code brand lime
  shell: '#9098a7',
}

let providerDefinitions = new Map<string, ProviderDefinition>()

export function setProviderDefinitions(defs: ProviderDefinition[]): void {
  providerDefinitions = new Map(defs.map((d) => [d.id, d]))
}

// Official brand marks (paths from the LobeHub icon set / Simple Icons,
// viewBox 0 0 24 24). These are the real logos, not redrawn approximations.
const CLAUDE_PATH =
  'M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z'
const CODEX_PATH =
  'M8.086.457a6.105 6.105 0 013.046-.415c1.333.153 2.521.72 3.564 1.7a.117.117 0 00.107.029c1.408-.346 2.762-.224 4.061.366l.063.03.154.076c1.357.703 2.33 1.77 2.918 3.198.278.679.418 1.388.421 2.126a5.655 5.655 0 01-.18 1.631.167.167 0 00.04.155 5.982 5.982 0 011.578 2.891c.385 1.901-.01 3.615-1.183 5.14l-.182.22a6.063 6.063 0 01-2.934 1.851.162.162 0 00-.108.102c-.255.736-.511 1.364-.987 1.992-1.199 1.582-2.962 2.462-4.948 2.451-1.583-.008-2.986-.587-4.21-1.736a.145.145 0 00-.14-.032c-.518.167-1.04.191-1.604.185a5.924 5.924 0 01-2.595-.622 6.058 6.058 0 01-2.146-1.781c-.203-.269-.404-.522-.551-.821a7.74 7.74 0 01-.495-1.283 6.11 6.11 0 01-.017-3.064.166.166 0 00.008-.074.115.115 0 00-.037-.064 5.958 5.958 0 01-1.38-2.202 5.196 5.196 0 01-.333-1.589 6.915 6.915 0 01.188-2.132c.45-1.484 1.309-2.648 2.577-3.493.282-.188.55-.334.802-.438.286-.12.573-.22.861-.304a.129.129 0 00.087-.087A6.016 6.016 0 015.635 2.31C6.315 1.464 7.132.846 8.086.457zm-.804 7.85a.848.848 0 00-1.473.842l1.694 2.965-1.688 2.848a.849.849 0 001.46.864l1.94-3.272a.849.849 0 00.007-.854l-1.94-3.393zm5.446 6.24a.849.849 0 000 1.695h4.848a.849.849 0 000-1.696h-4.848z'
const OPENCODE_PATH = 'M16 6H8v12h8V6zm4 16H4V2h16v20z'

/** Official provider mark — readable at 12–18px. */
export function ProviderIcon({ provider, size = 14 }: Props) {
  const gid = useId()
  const custom = providerDefinitions.get(provider)

  if (custom?.iconSvg) {
    return (
      <img
        className="provider-icon"
        width={size}
        height={size}
        alt=""
        src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(
          custom.iconSvg,
        )}`}
      />
    )
  }

  switch (provider) {
    case 'claude':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          className="provider-icon"
        >
          <path d={CLAUDE_PATH} fill={COLORS.claude} />
        </svg>
      )

    case 'codex':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          className="provider-icon"
        >
          <defs>
            <linearGradient
              id={gid}
              gradientUnits="userSpaceOnUse"
              x1="4"
              y1="3"
              x2="20"
              y2="21"
            >
              <stop offset="0%" stopColor="#9199f3" />
              <stop offset="100%" stopColor="#475bf2" />
            </linearGradient>
          </defs>
          <path
            d={CODEX_PATH}
            fill={`url(#${gid})`}
            fillRule="evenodd"
            clipRule="evenodd"
          />
        </svg>
      )

    case 'opencode':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          className="provider-icon"
        >
          <path d={OPENCODE_PATH} fill={COLORS.opencode} />
        </svg>
      )

    case 'kilo':
      // Official Kilo Code mark: pixel-art glyph on the brand lime square
      // (Kilo-Org/kilocode favicon, viewBox 0 0 32 32).
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 32 32"
          className="provider-icon"
        >
          <rect width="32" height="32" fill={COLORS.kilo} />
          <g fill="#000000" fillRule="evenodd">
            <path d="M23,26v-2h3v-5l-2-2h-4v2h-3v5l2,2h4ZM20,20h3v3h-3v-3Z" />
            <rect x="12" y="17" width="3" height="3" />
            <polygon points="26 12 23 12 23 9 20 6 17 6 17 9 20 9 20 12 17 12 17 15 26 15 26 12" />
            <path d="M0,0v32h32V0H0ZM29,29H3V3h26v26Z" />
            <polygon points="15 26 15 23 9 23 9 17 6 17 6 23.1875 8.8125 26 15 26" />
            <rect x="12" y="6" width="3" height="3" />
            <polygon points="9 12 12 12 12 15 15 15 15 12 12 9 9 9 9 6 6 6 6 15 9 15 9 12" />
          </g>
        </svg>
      )

    case 'shell':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          stroke={COLORS.shell}
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="provider-icon"
        >
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <polyline points="7 10 10 12.5 7 15" />
          <line x1="12" y1="15.5" x2="17" y2="15.5" />
        </svg>
      )

    default: {
      const label = providerLabel(provider)
      const color = providerColor(provider)
      return (
        <span
          className="provider-icon provider-icon-fallback"
          style={{
            width: size,
            height: size,
            background: color,
            fontSize: Math.max(8, Math.floor(size * 0.5)),
          }}
        >
          {label.slice(0, 1).toUpperCase()}
        </span>
      )
    }
  }
}

export function providerColor(provider: Provider): string {
  return providerDefinitions.get(provider)?.iconColor ?? COLORS[provider] ?? '#9098a7'
}

export function providerLabel(provider: Provider): string {
  return providerDefinitions.get(provider)?.label ?? ({
    claude: 'Claude',
    codex: 'Codex',
    opencode: 'OpenCode',
    kilo: 'Kilo Code',
    shell: 'Shell',
  }[provider] ?? provider)
}
