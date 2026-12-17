import { decompressFile } from '@autonomys/auto-dag-data'
import { apiCalls } from '../src/api/calls/index'
import { OffchainFileMetadata, OffchainFolderMetadata } from '../src/api/models/objects'
import { CompressionAlgorithm, EncryptionAlgorithm } from '../src/api/models/uploads'
import { AutoDriveApiHandler } from '../src/api/types'
import { createApiInterface } from '../src/api/wrappers'

jest.mock('@autonomys/auto-dag-data', () => ({
  decompressFile: jest.fn(),
  CompressionAlgorithm: { ZLIB: 'zlib' },
  EncryptionAlgorithm: { AES_256_GCM: 'aes-256-gcm' },
  decryptFile: jest.fn(),
}))

describe('downloadFile password validation', () => {
  const dummyHandler: AutoDriveApiHandler = {
    sendAPIRequest: jest.fn(),
    sendDownloadRequest: jest.fn(),
    baseUrl: 'https://example.com/api',
    downloadBaseUrl: 'https://example.com/downloads',
  }

  const encryptedMetadata: OffchainFileMetadata = {
    type: 'file',
    dataCid: 'data-cid',
    totalSize: '100',
    totalChunks: 1,
    chunks: [],
    uploadOptions: {
      encryption: {
        algorithm: EncryptionAlgorithm.AES_256_GCM,
      },
    },
  }

  const api = createApiInterface(dummyHandler)

  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('should throw an error without calling downloadObject when file is encrypted and no password is provided', async () => {
    jest.spyOn(apiCalls, 'getObjectMetadata').mockResolvedValue(encryptedMetadata)

    const downloadSpy = jest.spyOn(apiCalls, 'downloadObject')

    await expect(api.downloadFile('test-cid')).rejects.toThrow(
      'Password is required to decrypt the file',
    )
    expect(downloadSpy).not.toHaveBeenCalled()
  })

  it('should call downloadObject when password is provided for encrypted file', async () => {
    jest.spyOn(apiCalls, 'getObjectMetadata').mockResolvedValue(encryptedMetadata)

    const emptyStream = new ReadableStream<Uint8Array>()
    const downloadSpy = jest.spyOn(apiCalls, 'downloadObject').mockResolvedValue(emptyStream)

    await api.downloadFile('test-cid', 'correct-password')
    expect(downloadSpy).toHaveBeenCalledWith(dummyHandler, { cid: 'test-cid' })
  })
})

describe('downloadFile compression handling', () => {
  const dummyHandler: AutoDriveApiHandler = {
    sendAPIRequest: jest.fn(),
    sendDownloadRequest: jest.fn(),
    baseUrl: 'https://example.com/api',
    downloadBaseUrl: 'https://example.com/downloads',
  }

  const api = createApiInterface(dummyHandler)

  afterEach(() => {
    jest.restoreAllMocks()
    jest.clearAllMocks()
  })

  it('skips decompressFile for folder metadata even when uploadOptions.compression is set', async () => {
    const folderMetadata: OffchainFolderMetadata = {
      type: 'folder',
      dataCid: 'folder-cid',
      totalSize: '6',
      totalFiles: 1,
      children: [],
      uploadOptions: {
        compression: {
          algorithm: CompressionAlgorithm.ZLIB,
          level: 9,
        },
      },
    }

    const zipBytes = Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00])
    const zipStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(zipBytes)
        controller.close()
      },
    })

    jest.spyOn(apiCalls, 'getObjectMetadata').mockResolvedValue(folderMetadata)
    jest.spyOn(apiCalls, 'downloadObject').mockResolvedValue(zipStream)

    const chunks: Buffer[] = []
    for await (const chunk of await api.downloadFile('folder-cid')) {
      chunks.push(Buffer.from(chunk))
    }

    expect(decompressFile).not.toHaveBeenCalled()
    expect(Buffer.concat(chunks)).toEqual(Buffer.from(zipBytes))
  })

  it('calls decompressFile for file metadata when uploadOptions.compression is set', async () => {
    const fileMetadata: OffchainFileMetadata = {
      type: 'file',
      dataCid: 'file-cid',
      totalSize: '100',
      totalChunks: 1,
      chunks: [],
      uploadOptions: {
        compression: {
          algorithm: CompressionAlgorithm.ZLIB,
          level: 9,
        },
      },
    }

    const emptyStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.close()
      },
    })
    const decompressedIterable = (async function* () {
      yield Buffer.from('hello')
    })()

    jest.spyOn(apiCalls, 'getObjectMetadata').mockResolvedValue(fileMetadata)
    jest.spyOn(apiCalls, 'downloadObject').mockResolvedValue(emptyStream)
    jest.mocked(decompressFile).mockReturnValue(decompressedIterable)

    const result = await api.downloadFile('file-cid')

    expect(decompressFile).toHaveBeenCalledWith(expect.anything(), {
      algorithm: 'zlib',
    })
    expect(result).toBe(decompressedIterable)
  })
})
