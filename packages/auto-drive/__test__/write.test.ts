import { NetworkId } from '@autonomys/auto-utils/constants'
import { publicDownloadUrl } from '../src/api/calls/download'
import { restoreObject, shareObject, unpublishObject } from '../src/api/calls/write'
import { createAutoDriveApi } from '../src/api/connection'
import { apiEndpoints, downloadServiceEndpoints } from '../src/api/networks'
import { AutoDriveApiHandler } from '../src/api/types'
import { createApiInterface } from '../src/api/wrappers'

const CID = 'bafkr6ie6bmatqklzhvyjbvbeb5lg6lptibzpcxsmzv33ttplzdw2wsl2ta'

const createMockApi = (response: () => Response) => {
  const sendAPIRequest = jest.fn<Promise<Response>, [string, Partial<Request>, BodyInit?]>(
    async () => response(),
  )
  const api: AutoDriveApiHandler = {
    sendAPIRequest,
    sendDownloadRequest: jest.fn(),
    baseUrl: 'https://example.invalid/api',
    downloadBaseUrl: 'https://example.invalid/downloads',
  }
  return { api, sendAPIRequest }
}

// What auto-drive sends: 204 with no body on success (also when the caller has
// no link for the object), and `{ error: <message> }` for an uncoded error.
const noContent = () => new Response(null, { status: 204 })
const forbidden = () =>
  new Response(JSON.stringify({ error: 'User does not have access to this object' }), {
    status: 403,
    headers: { 'Content-Type': 'application/json' },
  })
// What auto-drive's `res.sendStatus(200)` sends: a plain-text `OK`, not JSON.
const plainTextOk = () =>
  new Response('OK', {
    status: 200,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  })

describe('unpublishObject', () => {
  it('sends a POST to the unpublish endpoint of the CID', async () => {
    const { api, sendAPIRequest } = createMockApi(noContent)

    await unpublishObject(api, { cid: CID })

    expect(sendAPIRequest).toHaveBeenCalledTimes(1)
    expect(sendAPIRequest).toHaveBeenCalledWith(`/objects/${CID}/unpublish`, { method: 'POST' })
  })

  it('resolves on a 204 with an empty body', async () => {
    const { api } = createMockApi(noContent)

    await expect(unpublishObject(api, { cid: CID })).resolves.toBeUndefined()
  })

  it('throws with the server message when the request fails', async () => {
    const { api } = createMockApi(forbidden)

    await expect(unpublishObject(api, { cid: CID })).rejects.toThrow(
      'Failed to unpublish object: User does not have access to this object',
    )
  })

  it('is exposed by createApiInterface', async () => {
    const { api, sendAPIRequest } = createMockApi(noContent)

    await expect(createApiInterface(api).unpublishObject(CID)).resolves.toBeUndefined()
    expect(sendAPIRequest).toHaveBeenCalledWith(`/objects/${CID}/unpublish`, { method: 'POST' })
  })
})

describe('restoreObject', () => {
  it('sends a POST to the restore endpoint and resolves on a plain-text 200 OK', async () => {
    const { api, sendAPIRequest } = createMockApi(plainTextOk)

    await expect(restoreObject(api, { cid: CID })).resolves.toBeUndefined()
    expect(sendAPIRequest).toHaveBeenCalledWith(`/objects/${CID}/restore`, { method: 'POST' })
  })
})

describe('shareObject', () => {
  it('sends the public ID to the share endpoint and resolves on a plain-text 200 OK', async () => {
    const { api, sendAPIRequest } = createMockApi(plainTextOk)

    await expect(
      shareObject(api, { cid: CID, publicId: 'user-public-id-123' }),
    ).resolves.toBeUndefined()
    expect(sendAPIRequest).toHaveBeenCalledWith(
      `/objects/${CID}/share`,
      expect.objectContaining({ method: 'POST' }),
      JSON.stringify({ publicId: 'user-public-id-123' }),
    )
  })
})

describe('publicDownloadUrl and publishObject', () => {
  const PUBLISHED_ID = 'published-object-id-123'

  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('builds publicDownloadUrl from api.baseUrl instead of api.downloadBaseUrl', () => {
    const { api } = createMockApi(noContent)

    expect(publicDownloadUrl(api, PUBLISHED_ID)).toBe(
      `https://example.invalid/api/objects/${PUBLISHED_ID}/public`,
    )
  })

  it('returns the main API public URL when configured with NetworkId.MAINNET', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ result: PUBLISHED_ID }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    const api = createAutoDriveApi({
      apiKey: 'test-api-key',
      network: NetworkId.MAINNET,
    })

    const url = await api.publishObject(CID)

    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(fetchSpy).toHaveBeenCalledWith(
      `${apiEndpoints[NetworkId.MAINNET]}/objects/${CID}/publish`,
      expect.objectContaining({ method: 'POST' }),
    )
    expect(url).toBe(`${apiEndpoints[NetworkId.MAINNET]}/objects/${PUBLISHED_ID}/public`)
    expect(url).not.toContain(downloadServiceEndpoints[NetworkId.MAINNET])
  })

  it('returns the apiUrl public URL when explicit apiUrl and downloadServiceUrl differ', async () => {
    const apiUrl = 'https://api.example.invalid/api'
    const downloadServiceUrl = 'https://downloads.example.invalid/api'
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ result: PUBLISHED_ID }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    const api = createAutoDriveApi({
      apiKey: 'test-api-key',
      apiUrl,
      downloadServiceUrl,
    })

    const url = await api.publishObject(CID)

    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(fetchSpy).toHaveBeenCalledWith(
      `${apiUrl}/objects/${CID}/publish`,
      expect.objectContaining({ method: 'POST' }),
    )
    expect(url).toBe(`${apiUrl}/objects/${PUBLISHED_ID}/public`)
  })

  it('throws with the server message when publishObject fails', async () => {
    const { api } = createMockApi(forbidden)

    await expect(createApiInterface(api).publishObject(CID)).rejects.toThrow(
      'Failed to publish object: User does not have access to this object',
    )
  })
})
