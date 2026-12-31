import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { placeIsOurs } from './postgres-server'

/** A pid file left behind by a server that was killed, and what may be at the place it names since. */

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'clearping-place-'))
const dir = path.join(root, 'postgres')
fs.mkdirSync(dir, { mode: 0o700 })
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

/** The number of a process that has ended. */
const gone = () => spawnSync(process.execPath, ['--version']).pid

describe('the place a pid file names', () => {
  it.skipIf(process.platform === 'win32')('is only a folder of the same owner that nobody else can open', () => {
    const socketDir = path.join(root, 'socket')
    const ours = () => placeIsOurs(dir, { pid: gone(), socketDir })
    expect(ours()).toBe(false)
    fs.mkdirSync(socketDir, { mode: 0o700 })
    expect(ours()).toBe(true)
    fs.chmodSync(socketDir, 0o755)
    expect(ours()).toBe(false)

    const link = path.join(root, 'link')
    fs.chmodSync(socketDir, 0o700)
    fs.symlinkSync(socketDir, link)
    expect(placeIsOurs(dir, { pid: gone(), socketDir: link })).toBe(false)
  })

  it('is not ours as a port once the process is gone', () => {
    expect(placeIsOurs(dir, { pid: gone(), socketDir: '' })).toBe(false)
  })
})
