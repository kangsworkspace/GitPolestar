import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { baseChoices, bareName, ghNotice, prCreateArgs, prProblem, unpushed } from '@shared/pr'
import { formatCommand } from '@shared/gitParse'
import { t } from '@shared/i18n'
import { blockedBy, preview } from '../actions'
import { useAccount } from '../account'
import { clashFiles } from '../drop'
import { pushFirst, usePr, type PrForm } from '../pr'
import { useStore, type Tab } from '../store'
import { Icon } from './Icon'
import { LoginBox } from './Account'
import { ClashMark } from './Motion'

/**
 * 「PR 만들기…」 (M4b · GitKraken 결 12-16): from which branch into which, title (its last commit), text
 * (the repository's template), draft, reviewers · assignees · labels → the commands it will run → a
 * confirm strip → the PR opens. Commits that are not on the remote yet are pushed first, and the strip
 * says so. gh missing / not logged in: 「gh 설치」 / 「GitHub 로그인」 in place of the form (계정, 12-14),
 * and the form comes back by itself once gh can.
 */
export function PrSheet({ tab }: { tab: Tab }) {
  const root = tab.root
  const f = usePr((s) => s.forms[root])
  const gh = usePr((s) => s.repos[root]?.state)
  const prs = usePr((s) => s.repos[root]?.prs)
  const me = useAccount((s) => (s.auth?.kind === 'ok' ? s.auth.user?.login : undefined))
  const rules = useStore((s) => s.settings.repos?.[root])
  const st = usePr.getState
  const setPreview = useStore((s) => s.setPreview)
  const title = useRef<HTMLInputElement>(null)

  useEffect(() => {
    title.current?.focus()
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      const cur = st().forms[root]
      if (cur?.busy) return
      if (cur?.confirm) st().setForm(root, { confirm: false })
      else st().closeForm(root)
    }
    window.addEventListener('keydown', esc, true)
    return () => window.removeEventListener('keydown', esc, true)
  }, [root, st])

  // Would the two collide? Tried only for the checked-out branch (충돌 미리 알림 knows no other pair).
  const [clash, setClash] = useState(0)
  const [head, base, current] = [f?.head, f?.base, tab.refs?.head.branch]
  useEffect(() => {
    setClash(0)
    const other = tab.refs?.refs.find((r) => r.kind === 'remote' && bareName(tab.refs?.remotes ?? [], r.name) === base)?.name
    if (!head || head !== current || !other) return
    let live = true
    void clashFiles(root, { head, other }).then((n) => live && setClash(n))
    return () => {
      live = false
    }
  }, [root, head, base, current, tab.refs])

  if (!f) return null
  const close = () => !f.busy && st().closeForm(root)
  const refs = tab.refs?.refs ?? []
  const remotes = tab.refs?.remotes ?? []
  const remoteNames = refs.filter((r) => r.kind === 'remote').map((r) => r.name)
  const heads = [...new Set([...refs.filter((r) => r.kind === 'local').map((r) => r.name), ...remoteNames.map((n) => bareName(remotes, n))])].filter((n) => n !== 'HEAD').sort()
  const bases = baseChoices(remoteNames, f.head)
  const there = prs?.find((p) => !p.fork && p.head === f.head && p.base === f.base)
  const push = pushFirst(tab, f.head)
  const behind = unpushed(f.head, tab.refs)
  const blocked = blockedBy(push, rules)
  const problem = prProblem(f) ?? (there ? t('toolbar.hasPr', { n: there.number }) : blocked)
  const lines = [...(push ? [preview(push)] : []), formatCommand(prCreateArgs(f), 'gh')]
  const ghLine = !gh ? '…' : gh.kind === 'missing' || gh.kind === 'login' ? ghNotice(gh) : null
  const set = (patch: Partial<PrForm>) => st().setForm(root, { ...patch, confirm: false, error: undefined })
  const c = f.choices
  const pick = (name: string, value: string, options: string[], on: (v: string) => void) => (
    <select className="in mono" value={value} onChange={(e) => on(e.target.value)} aria-label={name} title={name}>
      {!options.includes(value) && <option value={value}>{value || '—'}</option>}
      {options.map((b) => (
        <option key={b} value={b}>
          {b}
        </option>
      ))}
    </select>
  )

  return (
    <div className="setbg" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <section className="sets prs" role="dialog" aria-modal="true" aria-label={t('pr.create')}>
        <div className="setmain">
          <header className="seth">
            <Icon name="pr" small />
            <b>{t('pr.create')}</b>
            <span className="sp" />
            <button className="ib" aria-label={t('pr.close')} title={t('common.closeEsc')} onClick={close}>
              <Icon name="x" small />
            </button>
          </header>
          {ghLine ? (
            <div className="setbody">
              {gh?.kind === 'login' || gh?.kind === 'missing' ? (
                // 계정 (12-14): log in right here — the code shows in this sheet. 터미널 stays under 「…」.
                <span className="prbtns prlog">
                  <LoginBox root={root} />
                  <span className="sp" />
                  {gh.kind === 'login' && (
                    <button
                      className="ib"
                      aria-label={t('common.more')}
                      aria-haspopup="menu"
                      title={t('common.terminal')}
                      onClick={() =>
                        void window.tail.popupMenu([{ id: 'terminal', label: t('common.terminal') }]).then((id) => id === 'terminal' && void window.tail.openTerminal(root))
                      }
                    >
                      <Icon name="more" small />
                    </button>
                  )}
                </span>
              ) : (
                <p className="prgh">{ghLine}</p>
              )}
            </div>
          ) : (
            <div className="setbody">
              <div className="prpair">
                {pick(t('pr.head'), f.head, heads, (v) => {
                  set({ head: v })
                  st().pickHead(root, v)
                })}
                <span className="prto" aria-hidden="true">→</span>
                {pick(t('pr.base.aria'), f.base, bases, (v) => set({ base: v }))}
                {clash > 0 && (
                  <span className="prclash" title={t('drop.clash', { n: clash })}>
                    <ClashMark title={t('drop.clash', { n: clash })} />
                    {t('common.files', { n: clash })}
                  </span>
                )}
              </div>
              <div className="prcols">
                <div className="prmain">
                  <label className="prf">
                    <span className="rsl">{t('pr.title')}</span>
                    <input ref={title} className="in" value={f.title} onChange={(e) => set({ title: e.target.value })} aria-label={t('pr.title.aria')} />
                  </label>
                  <div className="prf">
                    <span className="rsl prbl">
                      {t('pr.body')}
                      {!!c?.templates.length && (
                        <select className="in prtpl" value={f.template} onChange={(e) => st().pickTemplate(root, e.target.value)} aria-label={t('pr.template')} title={t('pr.template')}>
                          <option value="">{t('pr.template.none')}</option>
                          {c.templates.map((x) => (
                            <option key={x.name} value={x.name}>
                              {x.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </span>
                    <textarea className="in" rows={9} value={f.body} onChange={(e) => set({ body: e.target.value })} aria-label={t('pr.body.aria')} placeholder={t('pr.body.hint')} />
                  </div>
                </div>
                <div className="prside">
                  <label className="rsck">
                    <input type="checkbox" checked={f.draft} onChange={(e) => set({ draft: e.target.checked })} />
                    <span>
                      <b>{t('pr.draft')}</b>
                    </span>
                  </label>
                  {/* GitHub takes no review from the one who asks for it. */}
                  <Picks label={t('pr.reviewers')} options={(c?.people ?? []).filter((x) => x !== me)} value={f.reviewers} onChange={(reviewers) => set({ reviewers })} />
                  <Picks label={t('pr.assignees')} options={c?.people ?? []} value={f.assignees} onChange={(assignees) => set({ assignees })} />
                  <Picks label={t('pr.labels')} options={(c?.labels ?? []).map((x) => x.name)} value={f.labels} onChange={(labels) => set({ labels })} color={(x) => c?.labels.find((l) => l.name === x)?.color} />
                </div>
              </div>
              {f.error && <p className="prerr">{f.error}</p>}
              {f.confirm ? (
                <div className="strip anim" role="alertdialog" aria-label={t('pr.confirm')}>
                  <div className="sl">
                    <Icon name={push ? 'push' : 'pr'} className="acc" />
                    <span className="tx">
                      <b>{push ? t('pr.pushCreate') : t('pr.create')}</b> — {f.head} → {f.base}
                      {f.draft ? t('pr.draftMark') : ''}
                    </span>
                    <span className="sp" />
                    <span className="bx">
                      <button className="btn sm pri" autoFocus disabled={f.busy} onClick={() => void st().create(root)}>
                        {f.busy ? t('pr.creating') : push ? t('pr.pushCreate') : t('pr.create')}
                      </button>
                      <button className="btn sm" disabled={f.busy} onClick={() => st().setForm(root, { confirm: false })}>
                        {t('common.cancel')}
                      </button>
                    </span>
                  </div>
                  {lines.map((x) => (
                    <span className="cmdp" key={x} title={x}>
                      {x}
                    </span>
                  ))}
                </div>
              ) : (
                <span className="prbtns">
                  {problem ? (
                    <span className="prerr">{problem}</span>
                  ) : (
                    behind && (
                      <span className="prwarn">
                        <Icon name="push" small />
                        {behind.n ? t('pr.unpushed', { n: behind.n }) : t('pr.notOnRemote')}
                      </span>
                    )
                  )}
                  <span className="sp" />
                  {there && (
                    <button
                      className="btn"
                      onClick={() => {
                        close()
                        st().openView(root, there.number)
                      }}
                    >
                      {t('pr.menu.view', { n: there.number })}
                    </button>
                  )}
                  <button className="btn" onClick={close}>
                    {t('common.cancel')}
                  </button>
                  <button
                    className="btn pri"
                    disabled={!!problem}
                    onMouseEnter={() => setPreview(lines.join(' && '), t('pr.create'))}
                    onMouseLeave={() => setPreview(null)}
                    onClick={() => st().setForm(root, { confirm: true })}
                  >
                    {push ? t('pr.pushCreateAsk') : t('pr.createAsk')}
                  </button>
                </span>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  )
}

/** Several of a list: what is picked (press to take it out) and one menu for the rest. Not there when there is nothing to pick. */
function Picks({ label, options, value, onChange, color }: { label: string; options: string[]; value: string[]; onChange: (v: string[]) => void; color?: (x: string) => string | undefined }) {
  if (!options.length) return null
  const rest = options.filter((x) => !value.includes(x))
  return (
    <div className="prf" role="group" aria-label={label}>
      <span className="rsl">{label}</span>
      {value.length > 0 && (
        <span className="prpicks">
          {value.map((x) => (
            <button key={x} className="prpick" onClick={() => onChange(value.filter((y) => y !== x))} title={t('pr.unpick', { name: x })} aria-label={t('pr.unpick', { name: x })}>
              {color && <LabelDot color={color(x)} />}
              {x}
              <Icon name="x" small />
            </button>
          ))}
        </span>
      )}
      {rest.length > 0 && (
        <select className="in" value="" onChange={(e) => onChange([...value, e.target.value])} aria-label={t('pr.pick', { what: label })}>
          <option value="">{t('pr.pick.add')}</option>
          {rest.map((x) => (
            <option key={x} value={x}>
              {x}
            </option>
          ))}
        </select>
      )}
    </div>
  )
}

/** A label's own colour, as GitHub keeps it */
export function LabelDot({ color }: { color?: string }) {
  return <i className="prld" style={{ '--c': color ? `#${color}` : 'var(--mute)' } as CSSProperties} />
}
