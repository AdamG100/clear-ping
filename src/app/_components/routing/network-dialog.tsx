'use client'

import { useState, type FormEvent } from 'react'
import { Button } from '@/components/arc/button/button'
import { Checkbox } from '@/components/arc/checkbox/checkbox'
import { Dialog, DialogContent } from '@/components/arc/dialog/dialog'
import { Input } from '@/components/arc/input/input'
import type { RoutingProbe } from '@/types/bgp'
import { useToast } from '@/components/notifications'

/**
 * Your own network's AS numbers: whose routes and traffic "From your network"
 * shows on each prefix's page. Usually one, your ISP's or your own.
 */

function parse(text: string): number[] | null {
  const words = text.split(/[\s,]+/).filter(Boolean)
  const asns = [...new Set(words.map(word => Number(word.replace(/^as/i, ''))))]
  return asns.every(asn => Number.isInteger(asn) && asn > 0 && asn <= 4_294_967_295) ? asns : null
}

export function NetworkDialog({
  open,
  onOpenChange,
  asns,
  agents,
  local,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  asns: number[]
  /** Every probe agent, and whether Routing uses it. */
  agents: RoutingProbe[]
  local: RoutingProbe
  onSaved: () => void
}) {
  const { notify, reportError } = useToast()
  const [text, setText] = useState(asns.map(asn => `AS${asn}`).join(', '))
  const [left, setLeft] = useState<string[]>(agents.filter(agent => !agent.included).map(agent => agent.id))
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const parsed = parse(text)
    if (!parsed) {
      setProblem('Give AS numbers, such as AS64500, separated by commas')
      return
    }
    setBusy(true)
    try {
      const put = (payload: object) =>
        fetch('/api/bgp', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      let response = await put({ homeAsns: parsed })
      let body = await response.json().catch(() => null)
      if (response.ok) {
        response = await put({ excludedAgents: left })
        body = await response.json().catch(() => null)
      }
      if (!response.ok) {
        setProblem(body?.error ?? `Server responded ${response.status}`)
        return
      }
      notify({
        tone: 'success',
        title: 'Routing probes updated',
      })
      onSaved()
      onOpenChange(false)
    } catch (error) {
      reportError('Could not set your network', error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Manage probes"
        description="Routing detects each probe's ASN from its public address or a trace. Selected probes apply to every prefix."
      >
        <form onSubmit={submit} noValidate className="space-y-4 text-foreground">
          <div className="rounded-2xl border border-border p-3">
            <p className="text-sm font-medium">{local.name}</p>
            <p className="mt-1 text-xs text-muted-foreground">{local.detectedAsn ? 'Detected AS' + local.detectedAsn + ' ' + (local.network ?? '') : 'No ASN detected yet'}</p>
          </div>
          {agents.length > 0 && (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Include remote probes</legend>
              {agents.map(agent => (
                <Checkbox
                  key={agent.id}
                  label={[agent.name, agent.detectedAsn ? 'AS' + agent.detectedAsn : 'ASN pending', agent.network].filter(Boolean).join(' / ')}
                  checked={!left.includes(agent.id)}
                  onCheckedChange={checked => setLeft(current => (checked === true ? current.filter(id => id !== agent.id) : [...current, agent.id]))}
                />
              ))}
            </fieldset>
          )}
          <Input
            label="Local ASN override (optional)"
            placeholder="Automatic"
            value={text}
            onChange={event => setText(event.target.value)}
            error={problem ?? undefined}
            spellCheck={false}
            autoComplete="off"
          />
          <p className="text-xs text-muted-foreground">Enter one or more ASNs separated by commas to override {local.name}. Clear this field to use automatic detection.</p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
