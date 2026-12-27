// Empty variables take precedence over Next's automatic dotenv loading.
export function desktopEnvironment(inherited, files) {
  const env = { ...inherited }
  for (const values of files) for (const key of Object.keys(values)) env[key] = ''
  for (const key of Object.keys(env)) {
    if (/^(?:VERCEL|NEXT_PUBLIC_|VITE_)/.test(key) || /(?:API_KEY|SECRET|TOKEN|PASSWORD|CONNECTION_STRING)$/i.test(key)) env[key] = ''
  }
  return { ...env, NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1', CURSADO_DESKTOP_BUILD: '1', VITE_CURSADO_DESKTOP: '1', PIZARRA_BACKEND_URL: 'https://cursado-realtime.dariorafael2005.workers.dev' }
}
