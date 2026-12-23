import { jest } from '@jest/globals'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { Readable } from 'stream'
import { FileResponse } from '../../models.js'
import { createFileCache } from '../fileCache.js'

const sqliteUris: string[] = []

// Yarn does not run dependency build scripts in this repo, so the native sqlite binding is missing
// and importing the real store throws.
jest.unstable_mockModule('@keyvhq/sqlite', () => ({
  default: class extends Map {
    constructor({ uri }: { uri: string }) {
      super()
      sqliteUris.push(uri)
    }
  },
}))

const { defaultInitMemoryConfig, defaultMemoryAndSqliteConfig } =
  await import('../defaultConfigs.js')

const CACHE_MAX_SIZE = 100

const fileResponse = (size: number): FileResponse => ({
  data: Readable.from([Buffer.alloc(size, 'x')]),
  mimeType: 'text/plain',
  size: BigInt(size),
})

const readSize = async (file: FileResponse | null): Promise<number | null> => {
  if (!file) {
    return null
  }
  let size = 0
  for await (const chunk of file.data) {
    size += chunk.length
  }
  return size
}

describe('default cache configs', () => {
  let dirname: string

  beforeEach(() => {
    dirname = fs.mkdtempSync(path.join(os.tmpdir(), 'default-configs-test-'))
    sqliteUris.length = 0
  })

  afterEach(() => {
    fs.rmSync(dirname, { recursive: true, force: true })
  })

  describe.each([
    {
      name: 'defaultMemoryAndSqliteConfig',
      createConfig: () =>
        defaultMemoryAndSqliteConfig({ dirname, cacheMaxSize: CACHE_MAX_SIZE, cacheTtl: 60_000 }),
    },
    {
      name: 'defaultInitMemoryConfig',
      createConfig: () => defaultInitMemoryConfig({ dirname, cacheMaxSize: CACHE_MAX_SIZE }),
    },
  ])('$name', ({ createConfig }) => {
    it('stores a file under dirname and reads it back', async () => {
      const config = createConfig()
      const cache = createFileCache(config)

      await cache.set('file:first', fileResponse(40))

      expect(config.cacheDir).toBe(path.join(dirname, 'files'))
      const cached = await cache.get('file:first')
      expect(cached).toMatchObject({ mimeType: 'text/plain', size: 40n })
      expect(await readSize(cached)).toBe(40)
    })

    it('evicts the least recently used entry from memory once cacheMaxSize is exceeded', async () => {
      const config = createConfig()
      const cache = createFileCache(config)
      const [memory] = config.stores

      await cache.set('file:first', fileResponse(40))
      await cache.set('file:second', fileResponse(40))
      await cache.set('file:third', fileResponse(40))

      expect(await memory.get('file:first')).toBeUndefined()
      expect(await memory.get('file:second')).toBeDefined()
      expect(await memory.get('file:third')).toBeDefined()
    })

    it('keeps an entry of exactly cacheMaxSize in memory', async () => {
      const config = createConfig()
      const [memory] = config.stores

      await createFileCache(config).set('file:first', fileResponse(CACHE_MAX_SIZE))

      expect(await memory.get('file:first')).toBeDefined()
    })

    it('skips an entry larger than cacheMaxSize without evicting others or raising the limit', async () => {
      const config = createConfig()
      const cache = createFileCache(config)
      const [memory] = config.stores

      await cache.set('file:first', fileResponse(40))
      await cache.set('file:oversized', fileResponse(CACHE_MAX_SIZE + 1))

      expect(await memory.get('file:oversized')).toBeUndefined()
      expect(await memory.get('file:first')).toBeDefined()

      await cache.set('file:second', fileResponse(40))
      await cache.set('file:third', fileResponse(40))

      expect(await memory.get('file:first')).toBeUndefined()
      expect(await memory.get('file:second')).toBeDefined()
      expect(await memory.get('file:third')).toBeDefined()
    })
  })

  it('defaultMemoryAndSqliteConfig serves an entry evicted from memory from sqlite', async () => {
    const config = defaultMemoryAndSqliteConfig({
      dirname,
      cacheMaxSize: CACHE_MAX_SIZE,
      cacheTtl: 60_000,
    })
    const cache = createFileCache(config)
    const [memory] = config.stores

    await cache.set('file:first', fileResponse(60))
    await cache.set('file:second', fileResponse(60))

    expect(sqliteUris).toEqual([path.join(dirname, 'files', 'files.sqlite')])
    expect(await memory.get('file:first')).toBeUndefined()
    expect(await readSize(await cache.get('file:first'))).toBe(60)
  })

  it('defaultMemoryAndSqliteConfig serves an entry larger than cacheMaxSize from sqlite', async () => {
    const cache = createFileCache(
      defaultMemoryAndSqliteConfig({ dirname, cacheMaxSize: CACHE_MAX_SIZE, cacheTtl: 60_000 }),
    )

    await cache.set('file:oversized', fileResponse(CACHE_MAX_SIZE + 1))

    expect(await readSize(await cache.get('file:oversized'))).toBe(CACHE_MAX_SIZE + 1)
  })
})
