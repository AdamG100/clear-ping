/**
 * The issuer of a single sign-on provider has to be a web address ClearPing can
 * ask for the provider's configuration: http or https (a provider on the same
 * network is often plain http). Pure, so the form and the server say the same
 * thing.
 */
export function issuerProblem(issuer: string): string | null {
  const text = issuer.trim()
  if (!text) return 'Give the issuer: the address of the provider, such as https://auth.example.com/application/o/clear-ping/'
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return `"${text}" is not a web address. Write it like https://auth.example.com/application/o/clear-ping/`
  }
  if (url.protocol === 'https:' || url.protocol === 'http:') return null
  return 'The issuer has to start with https:// or http://'
}
