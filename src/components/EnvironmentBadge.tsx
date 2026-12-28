// Same Neon branch id that scripts/check-env.mjs labels STAGING.
const STAGING_REF = 'ep-silent-unit-b8zt7nlx'

function databaseHost(): string {
  try { return new URL(process.env.DATABASE_URL ?? '').hostname } catch { return '' }
}

/** Server component: only the label reaches the browser, never the connection string. */
export function EnvironmentBadge() {
  if (!databaseHost().startsWith(STAGING_REF)) return null
  return (
    <div
      data-env="staging"
      className="pointer-events-none fixed bottom-2 left-2 z-[9999] rounded-md bg-amber-500 px-2 py-1 font-mono text-xs font-medium text-black shadow"
    >
      STAGING DB
    </div>
  )
}
