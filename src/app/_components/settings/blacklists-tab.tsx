'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { ExternalLink } from 'lucide-react'
import { Alert } from '@/components/arc/alert/alert'
import { Button } from '@/components/arc/button/button'
import { PasswordField } from '@/components/arc/password-field/password-field'
import { Skeleton } from '@/components/arc/skeleton/skeleton'
import { useToast } from '@/components/notifications'
import { announceSndsChanged, takeKeyFieldFocus } from '../targets/use-snds'

/**
 * Settings → Blacklists: the Microsoft SNDS key. Microsoft has no blocklist to
 * ask, so Outlook, Hotmail and Live are read from SNDS, with the key of the
 * account the addresses are registered to. The key is a secret: it is only ever
 * written here, and what the dashboard knows of it is whether there is one.
 */

const HINT = 'text-xs leading-relaxed text-muted-foreground'
const SNDS_URL = 'https://sendersupport.olc.protection.outlook.com/snds/'
const GUIDE_URL = '/docs/blacklists#microsoft-snds-outlook-hotmail-and-live'

type Test = { ok: true; ranges: number; addresses: number } | { ok: false; why: string }

function testSentence(test: Test & { ok: true }): string {
  if (test.ranges === 0) return 'The key works. Outlook is not blocking any of your addresses.'
  const ranges = `${test.ranges} blocked range${test.ranges === 1 ? '' : 's'}`
  return `The key works. Outlook is blocking ${ranges}, ${test.addresses} address${test.addresses === 1 ? '' : 'es'} in all.`
}

export function BlacklistsTab() {
  const { notify, reportError } = useToast()
  const [configured, setConfigured] = useState<boolean | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [key, setKey] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [test, setTest] = useState<Test | null>(null)

  const load = useCallback(async () => {
    const response = await fetch('/api/blacklists/snds', { cache: 'no-store' }).catch(() => null)
    const body = await response?.json().catch(() => null)
    if (response?.ok) setConfigured(body.configured === true)
    else setError(body?.error ?? 'Could not load the blacklist settings')
  }, [])

  useEffect(() => {
    // Loaded when the tab opens, which is after the first render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  // Someone who came here to add the key is put in its field.
  useEffect(() => {
    if (configured === null) return
    if (takeKeyFieldFocus() && !configured) document.getElementById('snds-key')?.focus()
  }, [configured])

  const save = async (event: FormEvent) => {
    event.preventDefault()
    setSaving(true)
    setProblem(null)
    try {
      const response = await fetch('/api/blacklists/snds', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key }),
      })
      const body = await response.json().catch(() => null)
      if (!response.ok) {
        if (response.status === 400 && body?.error) return setProblem(body.error)
        return reportError('Could not save the key', body?.error)
      }
      setConfigured(true)
      setKey('')
      setTest(null)
      announceSndsChanged()
      notify({ tone: 'success', title: 'Key saved', detail: 'Blacklist checks include Microsoft from their next check.' })
    } catch (failure) {
      reportError('Could not save the key', failure)
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    setRemoving(true)
    try {
      const response = await fetch('/api/blacklists/snds', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ remove: true }),
      })
      const body = await response.json().catch(() => null)
      if (!response.ok) return reportError('Could not remove the key', body?.error)
      setConfigured(false)
      setTest(null)
      announceSndsChanged()
      notify({ tone: 'info', title: 'Key removed', detail: 'Blacklist checks leave Microsoft out again.' })
    } catch (failure) {
      reportError('Could not remove the key', failure)
    } finally {
      setRemoving(false)
    }
  }

  const runTest = async () => {
    setTesting(true)
    setTest(null)
    try {
      const response = await fetch('/api/blacklists/snds/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(key.trim() ? { key } : {}),
      })
      const body = await response.json().catch(() => null)
      if (!response.ok) return reportError('Could not test the key', body?.error)
      setTest(body as Test)
    } catch (failure) {
      reportError('Could not test the key', failure)
    } finally {
      setTesting(false)
    }
  }

  if (error) return <Alert tone="danger" title="Could not load Blacklists">{error}</Alert>
  if (configured === null) return <Skeleton label="Loading Blacklists" lines={3} />

  return (
    <form className="max-w-xl space-y-5" onSubmit={save} noValidate>
      <div className="space-y-2">
        <p className="text-sm font-medium text-card-foreground">Microsoft SNDS</p>
        <p className={HINT}>
          Outlook, Hotmail and Live have no blocklist to ask. Microsoft tells the owner of an address how it rates it
          through Smart Network Data Services (SNDS), and with its key blacklist checks include Microsoft SNDS Blocklist,
          Red and Yellow. One key covers every address registered to that account.
        </p>
      </div>

      {!configured && (
        <Alert tone="info" title="How to get a key">
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              Sign in at{' '}
              <a href={SNDS_URL} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 font-medium text-primary underline-offset-2 hover:underline">
                Microsoft SNDS
                <ExternalLink size={12} strokeWidth={1.75} aria-hidden="true" />
              </a>{' '}
              with a Microsoft account.
            </li>
            <li>Choose <strong>Request Access</strong> and add the IP ranges you send mail from. Microsoft emails the contact for each range to confirm it is yours.</li>
            <li>Open <strong>Automated Data Access</strong>, turn it on, and copy the key it shows.</li>
            <li>Paste it below, then <strong>Save</strong> and <strong>Test</strong>.</li>
          </ol>
          <p className="mt-2">
            <a href={GUIDE_URL} target="_blank" rel="noreferrer noopener" className="font-medium text-primary underline-offset-2 hover:underline">
              Read more in the Blacklists guide
            </a>
          </p>
        </Alert>
      )}

      <PasswordField
        id="snds-key"
        label="SNDS key"
        placeholder={configured ? 'Leave blank to keep' : 'Paste the key from Automated Data Access'}
        description={configured ? 'A key is kept. Type one to replace it.' : 'Until a key is saved, the Microsoft lists show as not answering.'}
        value={key}
        onChange={event => setKey(event.target.value)}
        autoComplete="off"
        messages={{ showPassword: 'Show the key', hidePassword: 'Hide the key' }}
      />

      {problem && <Alert tone="danger" title="Not saved">{problem}</Alert>}

      {test?.ok === true && <Alert tone="success" title="Microsoft SNDS answered">{testSentence(test)}</Alert>}
      {test?.ok === false && <Alert tone="danger" title="Could not check with this key">{test.why}</Alert>}

      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={saving} disabled={!key.trim()}>
          Save
        </Button>
        <Button type="button" variant="secondary" loading={testing} disabled={!key.trim() && !configured} onClick={() => void runTest()}>
          Test
        </Button>
        {configured && (
          <Button type="button" variant="secondary" loading={removing} onClick={() => void remove()}>
            Remove the key
          </Button>
        )}
      </div>
      <p className={HINT}>
        Test fetches the list of blocked ranges with the key typed above, or the saved one, and says how many it sees.
        Nothing is saved by it.
      </p>
    </form>
  )
}
