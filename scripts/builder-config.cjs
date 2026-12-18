// electron-builder.yml + how to sign, decided by the environment (npm run build · dist).
//   CSC_NAME not set → ad-hoc signature, as the yml says. It never updates itself.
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

const origin = () => execFileSync('git', ['config', '--get', 'remote.origin.url'], { cwd: __dirname, encoding: 'utf8' })

/** 「owner/name」 of a GitHub address, else null. */
const slug = (url) => /^(?:https:\/\/github\.com\/|(?:ssh:\/\/)?git@github\.com[:/])([\w-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(url.trim())?.[1] ?? null

/**
 * Where an installed app looks for a new version (Resources/app-update.yml): the releases of this clone's origin.
 * No name is written in the repository, and a fork's builds look at the fork. No GitHub origin → no update files.
 */
function releases(read = origin) {
  try {
    return slug(read())
  } catch {
    return null
  }
}

/** The three ways electron-builder can sign in to the notary service. */
const canNotarize = (env) => Boolean(env.APPLE_KEYCHAIN_PROFILE || env.APPLE_API_KEY || env.APPLE_ID)

function config(env, list = identities, read = origin) {
  const at = releases(read)?.split('/')
  // electron-builder itself never uploads (`--publish never`): scripts/release.sh does, as a draft.
  const base = { extends: 'electron-builder.yml', publish: at ? { provider: 'github', owner: at[0], repo: at[1] } : null }
  const name = env.CSC_NAME?.trim()
  if (!name) return base
  // selfUpdate: only this build turns 자동 업데이트 on (src/main/updateEngine.ts).
  return { ...base, extraMetadata: { selfUpdate: true }, forceCodeSigning: true, mac: { identity: developerId(name, list()), hardenedRuntime: true, notarize: canNotarize(env) } }
}

module.exports = () => config(process.env)
module.exports.config = config
module.exports.releases = releases
