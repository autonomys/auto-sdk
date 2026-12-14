import {
  cidOfNode,
  cidToString,
  createChunkedFileIpldNode,
  createFileChunkIpldNode,
  decodeNode,
  PBNode,
} from '@autonomys/auto-dag-data'
import { jest } from '@jest/globals'
import { Readable } from 'stream'
import { createAutoFilesApi } from '../src/api'

const BASE_URL = 'https://files.example.invalid'
const CID = 'bafkr6itestcid'
const CHUNKS = ['chunk-0', 'chunk-1', 'chunk-2', 'chunk-3', 'chunk-4', 'chunk-5']

const chunkResponse = (index: number) =>
  index < CHUNKS.length ? new Response(CHUNKS[index]) : new Response(null, { status: 204 })

const serverError = () => new Response('boom', { status: 500, statusText: 'Internal Server Error' })

const mockGateway = (
  getChunk: (index: number) => Response,
  metadata: object = { size: String(CHUNKS.join('').length) },
) => {
  const requestedChunks: number[] = []
  jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
    const url = new URL(String(input))
    if (url.pathname === `/files/${CID}/metadata`) {
      return new Response(JSON.stringify(metadata))
    }
    if (url.pathname === `/files/${CID}/partial`) {
      const index = Number(url.searchParams.get('chunk'))
      requestedChunks.push(index)
      return getChunk(index)
    }
    throw new Error(`Unexpected request: ${url}`)
  })
  return { requestedChunks }
}

const readAll = async (stream: Readable) => {
  const parts: Buffer[] = []
  for await (const part of stream) {
    parts.push(part)
  }
  return Buffer.concat(parts).toString()
}

describe('createAutoFilesApi', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('ignores trailing slashes on the base URL', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ isBanned: false })))

    await createAutoFilesApi(`${BASE_URL}//`, 'test-secret').isFileBanned(CID)

    expect(String(fetchMock.mock.calls[0][0])).toBe(`${BASE_URL}/moderation/${CID}/status`)
  })
})

describe('getChunkedFile', () => {
  const api = createAutoFilesApi(BASE_URL, 'test-secret')

  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('retries a transiently failing chunk without skipping it', async () => {
    let chunk3Failures = 0
    const { requestedChunks } = mockGateway((index) =>
      index === 3 && chunk3Failures++ === 0 ? serverError() : chunkResponse(index),
    )

    const file = await api.getChunkedFile(CID, { retriesPerFetch: 1 })

    await expect(readAll(file.data)).resolves.toBe(CHUNKS.join(''))
    expect(requestedChunks).toEqual([0, 1, 2, 3, 3, 4, 5, 6])
  })

  it.each([0, 1])(
    'emits a stream error when a chunk keeps failing (retriesPerFetch: %i)',
    async (retriesPerFetch) => {
      const { requestedChunks } = mockGateway((index) =>
        index >= 2 ? serverError() : chunkResponse(index),
      )

      const file = await api.getChunkedFile(CID, { retriesPerFetch })

      await expect(readAll(file.data)).rejects.toThrow(
        'Error fetching chunk: 500 Internal Server Error',
      )
      expect(requestedChunks).toEqual([0, 1, ...Array(retriesPerFetch + 1).fill(2)])
    },
  )

  it('rejects after retriesPerFetch + 1 failed metadata fetches', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {})
    const fetchMock = jest.spyOn(global, 'fetch').mockRejectedValue(new TypeError('fetch failed'))

    await expect(api.getChunkedFile(CID, { retriesPerFetch: 1 })).rejects.toThrow('fetch failed')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('reports progress against the file size', async () => {
    mockGateway(chunkResponse)
    const onProgress = jest.fn()

    const file = await api.getChunkedFile(CID, { onProgress })
    await readAll(file.data)

    expect(onProgress.mock.calls.map(([progress]) => progress)).toEqual([
      0.1666, 0.3333, 0.5, 0.6666, 0.8333, 1, 1,
    ])
  })

  it('downloads an empty file while reporting progress', async () => {
    mockGateway(() => new Response(null, { status: 204 }), { size: '0' })
    const onProgress = jest.fn()

    const file = await api.getChunkedFile(CID, { onProgress })

    await expect(readAll(file.data)).resolves.toBe('')
    expect(onProgress.mock.calls).toEqual([[1]])
  })

  it('downloads a file whose metadata has no size while reporting progress', async () => {
    mockGateway(chunkResponse, {})
    const onProgress = jest.fn()

    const file = await api.getChunkedFile(CID, { onProgress })

    await expect(readAll(file.data)).resolves.toBe(CHUNKS.join(''))
    expect(onProgress.mock.calls).toEqual([[1]])
  })
})

describe('getNode', () => {
  const api = createAutoFilesApi(BASE_URL, 'test-secret')

  afterEach(() => {
    jest.restoreAllMocks()
  })

  // What the gateway sends: `res.json(node)` with `Data` as a Buffer, whose toJSON gives
  // `{ type: 'Buffer', data: [...] }`, and each link's `Hash` as a CID, whose toJSON gives
  // `{ '/': cid }`
  const gatewayResponse = (node: PBNode) =>
    new Response(JSON.stringify({ ...node, Data: node.Data && Buffer.from(node.Data) }))

  const chunk = createFileChunkIpldNode(Buffer.from('chunk data'))
  const root = createChunkedFileIpldNode(
    [cidOfNode(chunk), cidOfNode(createFileChunkIpldNode(Buffer.from('more data')))],
    BigInt(19),
    1,
    'file.txt',
  )

  it.each([
    ['a chunk node', chunk],
    ['a node with links', root],
    ['a node without data', { Links: root.Links }],
    [
      'a node with named and sized links',
      {
        ...root,
        Links: root.Links.map((link, i) => ({ ...link, Name: `link-${i}`, Tsize: 10 + i })),
      },
    ],
  ])('returns the encoded bytes of %s, which hash to its CID', async (_, node) => {
    const cid = cidToString(cidOfNode(node))
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValueOnce(gatewayResponse(node))

    const bytes = await api.getNode(cid)

    expect(String(fetchMock.mock.calls[0][0])).toBe(`${BASE_URL}/nodes/${cid}`)
    expect(cidToString(cidOfNode(decodeNode(new Uint8Array(bytes))))).toBe(cid)
  })

  it('throws an error with node endpoint context on failure', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response('not found', { status: 404, statusText: 'Not Found' }))

    await expect(api.getNode('bafkr6itestnode')).rejects.toThrow(
      'Error fetching node: 404 Not Found',
    )
  })
})

describe('CID path segments', () => {
  const api = createAutoFilesApi(BASE_URL, 'test-secret')

  afterEach(() => {
    jest.restoreAllMocks()
  })

  const mockGatewayResponses = () => {
    let requests = 0
    return jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      // No call here sends more than two requests, so a chunk loop that never gets its
      // 204 fails on the third instead of reading forever
      if (++requests > 2) {
        throw new Error(`Unexpected request: ${String(input)}`)
      }
      return String(input).includes('/partial')
        ? new Response(null, { status: 204 })
        : new Response(
            JSON.stringify({
              isCached: true,
              isBanned: false,
              success: true,
              size: '0',
              Links: [],
            }),
          )
    })
  }

  // Between them, these send every request that has a CID in its path
  const calls: [string, (cid: string) => Promise<unknown>, (cidPath: string) => string[]][] = [
    ['getFile', (cid) => api.getFile(cid), (p) => [`/files/${p}/status`, `/files/${p}?raw=true`]],
    [
      'getChunkedFile',
      (cid) => api.getChunkedFile(cid, { retriesPerFetch: 0 }).then((file) => readAll(file.data)),
      (p) => [`/files/${p}/metadata`, `/files/${p}/partial?chunk=0`],
    ],
    ['getNode', (cid) => api.getNode(cid), (p) => [`/nodes/${p}`]],
    ['banFile', (cid) => api.banFile(cid), (p) => [`/moderation/${p}/ban`]],
    ['unbanFile', (cid) => api.unbanFile(cid), (p) => [`/moderation/${p}/unban`]],
    ['isFileBanned', (cid) => api.isFileBanned(cid), (p) => [`/moderation/${p}/status`]],
  ]

  describe.each(calls)('%s', (_, call, requests) => {
    it.each([
      ['x/y?z#', 'x%2Fy%3Fz%23'],
      [`${CID}\n`, CID],
    ])('sends %j as %s', async (cid, cidPath) => {
      const fetchMock = mockGatewayResponses()

      await call(cid)

      expect(fetchMock.mock.calls.map(([input]) => String(input))).toEqual(
        requests(cidPath).map((path) => `${BASE_URL}${path}`),
      )
    })

    it.each(['', '.', '..', ' .. '])('rejects %j without sending a request', async (cid) => {
      const fetchMock = mockGatewayResponses()

      await expect(call(cid)).rejects.toThrow('Invalid CID')
      expect(fetchMock).not.toHaveBeenCalled()
    })
  })

  it('fails on a CID that cannot be encoded without retrying', async () => {
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {})
    const fetchMock = mockGatewayResponses()

    await expect(api.getChunkedFile('\uD800')).rejects.toThrow(URIError)
    expect(consoleError).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('sends a CID object as its string form', async () => {
    const cid = cidOfNode(createFileChunkIpldNode(Buffer.from('data')))
    const fetchMock = mockGatewayResponses()

    await api.isFileBanned(cid as unknown as string)

    expect(fetchMock.mock.calls.map(([input]) => String(input))).toEqual([
      `${BASE_URL}/moderation/${cidToString(cid)}/status`,
    ])
  })
})
