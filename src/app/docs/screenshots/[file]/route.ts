import { readFile } from 'node:fs/promises'
import path from 'node:path'

/** The screenshots the guides show, from `docs/screenshots/` (made-up demo data, never a real install). */
const SCREENSHOT = /^[a-z0-9-]+\.jpg$/

export async function GET(_request: Request, { params }: RouteContext<'/docs/screenshots/[file]'>) {
  const { file } = await params
  if (!SCREENSHOT.test(file)) return new Response('Not found', { status: 404 })
  try {
    const image = await readFile(path.join(/* turbopackIgnore: true */ process.cwd(), 'docs', 'screenshots', file))
    return new Response(new Uint8Array(image), {
      headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=3600' },
    })
  } catch {
    return new Response('Not found', { status: 404 })
  }
}
