// What the app shows or keeps (command line · 기록 · failure bands) never carries a credential.
// A remote can hold one in its address (https://<token>@host/…) and git · gh may repeat it.

const USERINFO = /\b(https?:\/\/)[^\s/@'"]+@/gi
const TOKEN = /\b(gh[opsur]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{16,}|glpat-[\w-]{16,}|sk-[\w-]{20,}|xox[abprs]-[\w-]{10,}|AKIA[0-9A-Z]{16})/g

/** Credentials → 「***」. ssh addresses (git@host) have none and stay as they are. */
export function redact(text: string): string {
  return text.replace(USERINFO, '$1***@').replace(TOKEN, '***')
}

/** Does this https address carry a user or a token? */
export function hasCredential(url: string): boolean {
  return redact(url) !== url
}
