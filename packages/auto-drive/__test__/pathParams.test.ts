import { Buffer } from 'buffer'
import {
  createAsyncDownload,
  dismissAsyncDownload,
  downloadObject,
  downloadStatus,
  getAsyncDownload,
  publicDownloadUrl,
} from '../src/api/calls/download'
import { getPaymentIntentStatus, watchPaymentTransaction } from '../src/api/calls/payment'
import {
  getObject,
  getObjectMetadata,
  getObjectSummary,
  getObjectUploadStatus,
} from '../src/api/calls/read'
import {
  completeUpload,
  createFileUploadWithinFolderUpload,
  uploadFileChunk,
} from '../src/api/calls/upload'
import {
  banObject,
  dismissReport,
  markObjectAsDeleted,
  publishObject,
  reportObject,
  restoreObject,
  shareObject,
  unpublishObject,
} from '../src/api/calls/write'
import { AutoDriveApiHandler } from '../src/api/types'
import { createApiInterface } from '../src/api/wrappers'

const CID = 'bafkr6ie6bmatqklzhvyjbvbeb5lg6lptibzpcxsmzv33ttplzdw2wsl2ta'

const createMockApi = () => {
  const sendAPIRequest = jest.fn<Promise<Response>, [string, Partial<Request>, BodyInit?]>(
    async () => new Response('{}', { status: 200 }),
  )
  const sendDownloadRequest = jest.fn<Promise<Response>, [string, Partial<Request>]>(
    async () => new Response('{}', { status: 200 }),
  )
  const api: AutoDriveApiHandler = {
    sendAPIRequest,
    sendDownloadRequest,
    baseUrl: 'https://example.invalid/api',
    downloadBaseUrl: 'https://example.invalid/downloads',
  }
  return { api, sendAPIRequest, sendDownloadRequest }
}

type Api = ReturnType<typeof createMockApi>

// Every call that puts a CID in the path, with the path it must send for a
// valid CID (the same as before) and the mock that receives it.
const cidCalls: Array<{
  name: string
  call: (api: AutoDriveApiHandler, cid: string) => Promise<unknown>
  path: (cid: string) => string
  sender: (mock: Api) => jest.Mock
}> = [
  {
    name: 'shareObject',
    call: (api, cid) => shareObject(api, { cid, publicId: 'someone' }),
    path: (cid) => `/objects/${cid}/share`,
    sender: (m) => m.sendAPIRequest,
  },
  {
    name: 'markObjectAsDeleted',
    call: (api, cid) => markObjectAsDeleted(api, { cid }),
    path: (cid) => `/objects/${cid}/delete`,
    sender: (m) => m.sendAPIRequest,
  },
  {
    name: 'restoreObject',
    call: (api, cid) => restoreObject(api, { cid }),
    path: (cid) => `/objects/${cid}/restore`,
    sender: (m) => m.sendAPIRequest,
  },
  {
    name: 'publishObject',
    call: (api, cid) => publishObject(api, { cid }),
    path: (cid) => `/objects/${cid}/publish`,
    sender: (m) => m.sendAPIRequest,
  },
  {
    name: 'unpublishObject',
    call: (api, cid) => unpublishObject(api, { cid }),
    path: (cid) => `/objects/${cid}/unpublish`,
    sender: (m) => m.sendAPIRequest,
  },
  {
    name: 'reportObject',
    call: (api, cid) => reportObject(api, { cid }),
    path: (cid) => `/objects/${cid}/report`,
    sender: (m) => m.sendAPIRequest,
  },
  {
    name: 'banObject',
    call: (api, cid) => banObject(api, { cid }),
    path: (cid) => `/objects/${cid}/ban`,
    sender: (m) => m.sendAPIRequest,
  },
  {
    name: 'dismissReport',
    call: (api, cid) => dismissReport(api, { cid }),
    path: (cid) => `/objects/${cid}/dismiss-report`,
    sender: (m) => m.sendAPIRequest,
  },
  {
    name: 'getObject',
    call: (api, cid) => getObject(api, { cid }),
    path: (cid) => `/objects/${cid}`,
    sender: (m) => m.sendAPIRequest,
  },
  {
    name: 'getObjectSummary',
    call: (api, cid) => getObjectSummary(api, { cid }),
    path: (cid) => `/objects/${cid}/summary`,
    sender: (m) => m.sendAPIRequest,
  },
  {
    name: 'getObjectUploadStatus',
    call: (api, cid) => getObjectUploadStatus(api, { cid }),
    path: (cid) => `/objects/${cid}/status`,
    sender: (m) => m.sendAPIRequest,
  },
  {
    name: 'getObjectMetadata',
    call: (api, cid) => getObjectMetadata(api, { cid }),
    path: (cid) => `/objects/${cid}/metadata`,
    sender: (m) => m.sendAPIRequest,
  },
  {
    name: 'downloadObject',
    call: (api, cid) => downloadObject(api, { cid }),
    path: (cid) => `/downloads/${cid}?ignoreEncoding=true`,
    sender: (m) => m.sendDownloadRequest,
  },
  {
    name: 'createAsyncDownload',
    call: (api, cid) => createAsyncDownload(api, cid),
    path: (cid) => `/downloads/async/${cid}`,
    sender: (m) => m.sendDownloadRequest,
  },
  {
    name: 'downloadStatus',
    call: (api, cid) => downloadStatus(api, cid),
    path: (cid) => `/downloads/${cid}/status`,
    sender: (m) => m.sendDownloadRequest,
  },
]

// Values that would change the route if they went into the path as they are,
// plus CIDs in formats Auto Drive never uses and values of the wrong length.
const invalidCids = [
  'bafyOTHER/delete?',
  'bafyVICTIM/delete#',
  '../../admin?',
  'x/ban?a#b',
  `${CID}/ban`,
  `${CID}%2Fban`,
  ` ${CID}`,
  '',
  CID.toUpperCase(),
  'QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG',
  'banana',
  CID.slice(0, -1),
  `${CID}a`,
]

describe.each(cidCalls)('$name', ({ call, path, sender }) => {
  it('sends the same path as before for a valid CID', async () => {
    const mock = createMockApi()

    await call(mock.api, CID).catch(() => undefined)

    expect(sender(mock)).toHaveBeenCalledTimes(1)
    expect(sender(mock).mock.calls[0][0]).toBe(path(CID))
  })

  it.each(invalidCids)('throws for %j and sends no request', async (cid) => {
    const mock = createMockApi()

    await expect(call(mock.api, cid)).rejects.toThrow(`Invalid CID: ${JSON.stringify(cid)}`)
    expect(mock.sendAPIRequest).not.toHaveBeenCalled()
    expect(mock.sendDownloadRequest).not.toHaveBeenCalled()
  })
})

// The id of `/objects/:id/public` is the id of the public link (a UUID that
// `publishObject` returns), not a CID, so it is encoded but not checked.
describe('publicDownloadUrl', () => {
  it('returns the same URL as before for a public link id', () => {
    const { api } = createMockApi()
    const id = '3f2b1c9e-8d4a-4f6b-9a1e-2c7d5e8f0a1b'

    expect(publicDownloadUrl(api, id)).toBe(`https://example.invalid/api/objects/${id}/public`)
  })

  it('encodes the id in the path', () => {
    const { api } = createMockApi()

    expect(publicDownloadUrl(api, 'x/ban?a#b')).toBe(
      'https://example.invalid/api/objects/x%2Fban%3Fa%23b/public',
    )
  })

  it.each(['', '.', '..'])('throws for %j', (id) => {
    const { api } = createMockApi()

    expect(() => publicDownloadUrl(api, id)).toThrow(`Invalid id: ${JSON.stringify(id)}`)
  })
})

describe('createApiInterface', () => {
  it('returns the public link of a published object', async () => {
    const mock = createMockApi()
    const id = '3f2b1c9e-8d4a-4f6b-9a1e-2c7d5e8f0a1b'
    mock.sendAPIRequest.mockResolvedValueOnce(Response.json({ result: id }))

    await expect(createApiInterface(mock.api).publishObject(CID)).resolves.toBe(
      `https://example.invalid/api/objects/${id}/public`,
    )
  })

  it('checks the CID before sending the request', async () => {
    const mock = createMockApi()

    await expect(createApiInterface(mock.api).publishObject('bafyOTHER/ban?')).rejects.toThrow(
      'Invalid CID: "bafyOTHER/ban?"',
    )
    expect(mock.sendAPIRequest).not.toHaveBeenCalled()
  })
})

// Ids that the server issues are not checked against a format, only encoded,
// so a value with path characters stays inside its own segment. Dot segments
// and an empty id are rejected: encoding leaves them as they are.
const ID = 'x/ban?a#b'
const ENCODED_ID = 'x%2Fban%3Fa%23b'
const invalidIds = ['', '.', '..']

const idCalls: Array<{
  name: string
  call: (api: AutoDriveApiHandler, id: string) => Promise<unknown>
  path: string
  sender: (mock: Api) => jest.Mock
}> = [
  {
    name: 'getAsyncDownload',
    call: (api, id) => getAsyncDownload(api, id),
    path: `/downloads/async/${ENCODED_ID}`,
    sender: (m) => m.sendDownloadRequest,
  },
  {
    name: 'dismissAsyncDownload',
    call: (api, id) => dismissAsyncDownload(api, id),
    path: `/downloads/async/${ENCODED_ID}/dismiss`,
    sender: (m) => m.sendDownloadRequest,
  },
  {
    name: 'createFileUploadWithinFolderUpload',
    call: (api, uploadId) =>
      createFileUploadWithinFolderUpload(api, {
        uploadId,
        name: 'a.txt',
        relativeId: 'a.txt',
        uploadOptions: {},
      }),
    path: `/uploads/folder/${ENCODED_ID}/file`,
    sender: (m) => m.sendAPIRequest,
  },
  {
    name: 'uploadFileChunk',
    call: (api, uploadId) => uploadFileChunk(api, { uploadId, chunk: Buffer.from('a'), index: 0 }),
    path: `/uploads/file/${ENCODED_ID}/chunk`,
    sender: (m) => m.sendAPIRequest,
  },
  {
    name: 'completeUpload',
    call: (api, uploadId) => completeUpload(api, { uploadId }),
    path: `/uploads/${ENCODED_ID}/complete`,
    sender: (m) => m.sendAPIRequest,
  },
  {
    name: 'watchPaymentTransaction',
    call: (api, id) => watchPaymentTransaction(api, id, '0xabc'),
    path: `/intents/${ENCODED_ID}/watch`,
    sender: (m) => m.sendAPIRequest,
  },
  {
    name: 'getPaymentIntentStatus',
    call: (api, id) => getPaymentIntentStatus(api, id),
    path: `/intents/${ENCODED_ID}`,
    sender: (m) => m.sendAPIRequest,
  },
]

describe.each(idCalls)('$name', ({ call, path, sender }) => {
  it('encodes the id in the path', async () => {
    const mock = createMockApi()

    await call(mock.api, ID).catch(() => undefined)

    expect(sender(mock)).toHaveBeenCalledTimes(1)
    expect(sender(mock).mock.calls[0][0]).toBe(path)
  })

  it.each(invalidIds)('throws for %j and sends no request', async (id) => {
    const mock = createMockApi()

    await expect(call(mock.api, id)).rejects.toThrow(`Invalid id: ${JSON.stringify(id)}`)
    expect(mock.sendAPIRequest).not.toHaveBeenCalled()
    expect(mock.sendDownloadRequest).not.toHaveBeenCalled()
  })
})
