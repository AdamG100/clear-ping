import { formatInZone } from '@/lib/time-zone'
import { daysLeftAt } from '@/lib/targets/expiry'
import type { LatestMeasurement } from '@/types/probe'
import { Countdown, Fact, Term, countdownTone } from './expiry-term'

/**
 * An SSL certificate monitor's page leads with the certificate: when it runs
 * out, who issued it and what it is valid for. How long the handshake took,
 * and whether the checks passed, follow in the cards and chart below.
 */
interface CertificatePanelProps {
  latest: Omit<LatestMeasurement, 'byFamily'> | undefined
}

export function CertificatePanel({ latest }: CertificatePanelProps) {
  const certificate = latest?.details?.certificate
  if (!latest || !certificate) return null

  // Counted from the check that read it, as an expiry alert is.
  const daysLeft = certificate.validTo !== undefined ? daysLeftAt(certificate.validTo, latest.timestamp) : certificate.daysLeft
  const tone = countdownTone(daysLeft)
  const names = certificate.altNames.slice(0, 4).join(', ') + (certificate.altNames.length > 4 ? ` and ${certificate.altNames.length - 4} more` : '')

  return (
    <section className="rounded-3xl border border-border bg-card px-4 py-5 @2xl/main:px-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-medium text-foreground">Certificate</h2>
        <p className="text-xs text-muted-foreground">
          Last checked {formatInZone(latest.timestamp, 'en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
        </p>
      </div>

      {daysLeft !== undefined && certificate.validTo !== undefined ? (
        <>
          <Countdown daysLeft={daysLeft} expiresAt={certificate.validTo} tone={tone} />
          {certificate.validFrom !== undefined && (
            <Term startedAt={certificate.validFrom} expiresAt={certificate.validTo} now={latest.timestamp.getTime()} tone={tone} started="Valid from" />
          )}
        </>
      ) : (
        <p className="mt-3 text-sm text-foreground">The server did not say when its certificate expires.</p>
      )}

      <dl className="mt-5 grid gap-x-8 gap-y-4 border-t border-border pt-4 @xl/main:grid-cols-4">
        {certificate.issuer && <Fact label="Issued by">{certificate.issuer}</Fact>}
        {certificate.subject && <Fact label="Issued to">{certificate.subject}</Fact>}
        {certificate.altNames.length > 0 && <Fact label="Valid for">{names}</Fact>}
        {latest.details?.tlsProtocol && <Fact label="Protocol" mono>{latest.details.tlsProtocol}</Fact>}
      </dl>
    </section>
  )
}
