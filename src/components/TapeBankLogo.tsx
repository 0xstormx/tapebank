interface TapeBankLogoMarkProps {
  size?: number;
  className?: string;
}

/**
 * TapeBank PRO — TapeOut-Native Bank Emblem
 * Fuses TapeOut's signature Navy (#082755) + Cobalt (#1F72EA) + 3-Block ascending
 * silicon motif with a precision Classical Bank pediment roof & treasury base.
 */
export function TapeBankLogoMark({
  size = 34,
  className = '',
}: TapeBankLogoMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* TapeOut Official Deep Royal Navy rounded die */}
      <rect width="64" height="64" rx="14" fill="#082755" />
      <rect
        x="1"
        y="1"
        width="62"
        height="62"
        rx="13"
        stroke="#1F72EA"
        strokeOpacity="0.45"
        strokeWidth="1.5"
      />

      {/* Precision Bank Pediment Triangle Roof on top */}
      <path
        d="M11 23.5L32 10.5L53 23.5H11Z"
        fill="#FFFFFF"
      />
      {/* Active Silicon Node in pediment center */}
      <circle cx="32" cy="18.2" r="2.2" fill="#082755" />

      {/* Upper architrave beam */}
      <rect x="11" y="25.5" width="42" height="3.2" rx="1.2" fill="#FFE585" />

      {/* TapeOut 3 Ascending Multichain Pillars: BNB Yellow · X Layer Black · Base Blue */}
      {/* Pillar 1 — BNB Smart Chain (Official BNB Yellow #F0B90B) */}
      <rect x="14" y="38" width="9" height="10" rx="1.5" fill="#F0B90B" />
      {/* Pillar 2 — X Layer (Jet Black #0B0D11 with crisp silver edge for contrast) */}
      <rect
        x="27.5"
        y="34"
        width="9"
        height="14"
        rx="1.5"
        fill="#0B0D11"
        stroke="#E2E8F0"
        strokeOpacity="0.78"
        strokeWidth="1.2"
      />
      {/* Pillar 3 — Base (Official Base Blue #0052FF with subtle bright rim) */}
      <rect
        x="41"
        y="30.5"
        width="9"
        height="17.5"
        rx="1.5"
        fill="#0052FF"
        stroke="#93C5FD"
        strokeOpacity="0.55"
        strokeWidth="0.9"
      />

      {/* Bank Foundation Plinth */}
      <rect x="10" y="50" width="44" height="4.2" rx="1.5" fill="#FFFFFF" />
    </svg>
  );
}

export function TapeBankWordmark({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <TapeBankLogoMark size={compact ? 28 : 34} className="shrink-0" />
      <span className="flex flex-col text-left leading-none">
        <span className="flex items-center gap-1.5">
          <span className="text-[17px] font-extrabold tracking-[-0.04em] text-[#082755]">
            Tape<span className="text-[#1F72EA]">Bank</span>
          </span>
          <span className="rounded border border-[#082755]/20 bg-[#ffe585] px-1.5 py-0.5 font-mono text-[9px] font-extrabold uppercase tracking-wider text-[#082755]">
            PRO
          </span>
        </span>
        {!compact && (
          <span className="mt-0.5 hidden font-mono text-[10px] font-medium text-[#59636d] xl:block">
            TapeOut Multichain Terminal
          </span>
        )}
      </span>
    </span>
  );
}
