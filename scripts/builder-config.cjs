// electron-builder.yml + how to sign, decided by the environment (npm run build · dist).
//   CSC_NAME not set → ad-hoc signature, as the yml says.
//   CSC_NAME set     → Developer ID + hardened runtime, and notarization when APPLE_* is there too.
// No value lives in the repository: scripts/release.sh reads them from outside.
const { execFileSync } = require('node:child_process')

const identities = () => execFileSync('security', ['find-identity', '-v', '-p', 'codesigning'], { encoding: 'utf8' })

/**
 * The SHA-1 of the one Developer ID Application certificate CSC_NAME means.
 * electron-builder falls back to any other certificate whose name matches (Apple Development too),
 * so the choice is made here, and a missing one stops the build.
 */
function developerId(name, list) {
  const found = list.split('\n').filter((l) => l.includes('"Developer ID Application:') && l.includes(name))
  const hashes = [...new Set(found.map((l) => /\b[0-9A-F]{40}\b/.exec(l)?.[0]).filter(Boolean))]
  if (hashes.length !== 1) throw new Error(`CSC_NAME: Developer ID Application 인증서 ${hashes.length}개 — 하나여야 한다`)
  return hashes[0]
}

/** The three ways electron-builder can sign in to the notary service. */
const canNotarize = (env) => Boolean(env.APPLE_KEYCHAIN_PROFILE || env.APPLE_API_KEY || env.APPLE_ID)

function config(env, list = identities) {
  const base = { extends: 'electron-builder.yml' }
  const name = env.CSC_NAME?.trim()
  if (!name) return base
  return { ...base, forceCodeSigning: true, mac: { identity: developerId(name, list()), hardenedRuntime: true, notarize: canNotarize(env) } }
}

module.exports = () => config(process.env)
module.exports.config = config
