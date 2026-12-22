// Failure / auth classification from real-looking git output. The git-run versions of these
// (push rejected, protected hook, 401 server, diverged pull, failing hook) are in writes.test.ts.
import { describe, expect, it } from 'vitest'
import { classifyFailure, keyLine, parseProgress } from '../src/shared/gitErrors'

const k = (stderr: string, stdout = '', kind?: Parameters<typeof classifyFailure>[2]) => classifyFailure(stderr, stdout, kind).kind

describe('classifyFailure', () => {
  it('authentication — the app never asks for a password', () => {
    expect(k("fatal: could not read Username for 'https://github.com': terminal prompts disabled")).toBe('auth')
    expect(k("remote: Invalid username or token.\nfatal: Authentication failed for 'https://github.com/you/shop-web.git/'")).toBe('auth')
    expect(k('git@github.com: Permission denied (publickey).\nfatal: Could not read from remote repository.')).toBe('auth')
    expect(k("fatal: unable to access 'https://x/': The requested URL returned error: 403")).toBe('auth')
    expect(k('Host key verification failed.\nfatal: Could not read from remote repository.')).toBe('ssh-host')
    const f = classifyFailure("fatal: could not read Username for 'https://github.com': terminal prompts disabled")
    expect(f.title).toMatch(/로그인/)
    expect(f.hint).toMatch(/묻거나 저장하지 않음/)
  })

  it('push rejections: behind · protected · server hook · stale lease', () => {
    expect(
      k(
        " ! [rejected]        main -> main (fetch first)\nerror: failed to push some refs to 'x'\nhint: Updates were rejected because the remote contains work that you do not\n"
      )
    ).toBe('behind')
    expect(k(' ! [rejected]        main -> main (non-fast-forward)')).toBe('behind')
    expect(
      k('remote: error: GH006: Protected branch update failed for refs/heads/main.\n ! [remote rejected] main -> main (protected branch hook declined)')
    ).toBe('protected')
    expect(k(' ! [remote rejected] main -> main (pre-receive hook declined)')).toBe('remote-rejected')
    expect(k(' ! [rejected]        main -> main (stale info)')).toBe('stale-lease')
    expect(k(" ! [rejected]        main -> main (remote ref updated since checkout)\nerror: failed to push some refs to 'x'\nhint: Updates were rejected because the tip of the remote-tracking branch has\n")).toBe('unseen')
  })

  it('pull / switch / stash / branch', () => {
    expect(k('fatal: Not possible to fast-forward, aborting.')).toBe('diverged')
    expect(k("hint: Diverging branches can't be fast-forwarded, you need to either:")).toBe('diverged')
    expect(k('error: Your local changes to the following files would be overwritten by checkout:\n\ta.txt\nPlease commit your changes or stash them before you switch branches.')).toBe('dirty')
    expect(k('CONFLICT (content): Merge conflict in a.txt\nAutomatic merge failed; fix conflicts and then commit the result.')).toBe('conflict')
    expect(k("error: the branch 'old' is not fully merged.")).toBe('not-merged')
    expect(k("fatal: a branch named 'x' already exists")).toBe('exists')
    expect(k('There is no tracking information for the current branch.')).toBe('no-upstream')
    expect(k("fatal: '/nope' does not appear to be a git repository")).toBe('no-remote')
    expect(k('No stash entries found.')).toBe('nothing')
    expect(k("fatal: Unable to create '/r/.git/index.lock': File exists.")).toBe('locked')
    expect(k("fatal: unable to access 'https://x/': Could not resolve host: x")).toBe('network')
  })

  it('commit: nothing to commit is on stdout; an unexplained failure is a hook', () => {
    expect(k('', 'On branch main\nnothing to commit, working tree clean\n', 'commit')).toBe('nothing')
    expect(k('lint failed: 3 problems\n', '', 'commit')).toBe('hook')
    expect(k('error: gpg failed to sign the data\nfatal: failed to write commit object', '', 'commit')).toBe('sign')
    expect(k('something odd', '', 'push')).toBe('other')
  })

  it('killed commands', () => {
    expect(k('\nTail: canceled')).toBe('canceled')
    expect(k('\nTail: timeout')).toBe('timeout')
  })
})

describe('keyLine · parseProgress', () => {
  it('picks the line that explains the failure', () => {
    expect(keyLine("remote: x\n ! [rejected]        main -> main (fetch first)\nerror: failed to push some refs to 'r'\nhint: blah")).toBe(
      "error: failed to push some refs to 'r'"
    )
    expect(keyLine('only one line')).toBe('only one line')
  })

  it('reads git --progress lines (\\r separated), latest wins', () => {
    expect(parseProgress('Enumerating objects: 5, done.\rCounting objects:  40% (2/5)\rCounting objects: 100% (5/5), done.\nWriting objects:  63% (12/19)\r')).toEqual({
      phase: 'Writing objects',
      percent: 63,
      count: '12/19'
    })
    expect(parseProgress('remote: Enumerating objects: 7')).toEqual({ phase: 'Enumerating objects', count: '7' })
    expect(parseProgress('To /tmp/x.git\n')).toBeNull()
  })
})
