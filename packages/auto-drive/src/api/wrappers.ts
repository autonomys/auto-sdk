import {
  asyncByChunk,
  asyncFromStream,
  bufferToAsyncIterable,
  bufferToIterable,
  fileToIterable,
} from '@autonomys/asynchronous'
import { Buffer } from 'buffer'
import { assertValidCustomerReference } from '../utils/customerReference'
import { lookupMimeType } from '../utils/mimeType'
import { progressToPercentage } from '../utils/misc'
import { publicDownloadUrl } from './calls/download'
import { apiCalls } from './calls/index'
import { PollOptions } from './models/payment'
import { ObjectSummary, Scope } from './models'
import { DownloadStatus } from './models/asyncDownloads'
import { PaginatedResult } from './models/common'
import { GenericFile, GenericFileWithinFolder } from './models/file'
import { constructFromInput, constructZipBlobFromTreeAndPaths } from './models/folderTree'
import { SubscriptionInfo } from './models/user'
import { AutoDriveApi, AutoDriveApiHandler, UploadFileOptions, UploadFolderOptions } from './types'

const UPLOAD_FILE_CHUNK_SIZE = 1024 * 1024

// Splits without copying, so a source that yields the whole file in one buffer is counted
// as it is consumed instead of all at once.
const splitBuffers = async function* (
  iterable: AsyncIterable<Buffer>,
  maxSize: number,
): AsyncIterable<Buffer> {
  for await (const buffer of iterable) {
    for (let offset = 0; offset < buffer.length; offset += maxSize) {
      yield buffer.subarray(offset, offset + maxSize)
    }
  }
}

const countBytes = async function* (
  iterable: AsyncIterable<Buffer>,
  onChunk: (bytes: number) => void,
): AsyncIterable<Buffer> {
  for await (const chunk of iterable) {
    onChunk(chunk.length)
    yield chunk
  }
}

const uploadFileChunks = async (
  api: AutoDriveApiHandler,
  fileUploadId: string,
  asyncIterable: AsyncIterable<Buffer>,
  uploadChunkSize: number = UPLOAD_FILE_CHUNK_SIZE,
  onProgress?: (uploadedBytes: number) => void,
): Promise<void> => {
  let index = 0
  let uploadBytes = 0
  for await (const chunk of asyncByChunk(asyncIterable, uploadChunkSize)) {
    await apiCalls.uploadFileChunk(api, { uploadId: fileUploadId, chunk, index })
    uploadBytes += chunk.length
    onProgress?.(uploadBytes)
    index++
  }
}

export const createApiInterface = (api: AutoDriveApiHandler): AutoDriveApi => {
  const uploadFileFromInput = async (
    file: File,
    options: UploadFileOptions = {},
    uploadChunkSize?: number,
  ): Promise<string> =>
    uploadFile(
      {
        read: () => fileToIterable(file),
        name: file.name,
        size: file.size,
        mimeType: file.type || undefined,
      },
      options,
      uploadChunkSize,
    )

  const uploadFile = async (
    file: GenericFile,
    options: UploadFileOptions = {},
    uploadChunkSize?: number,
  ): Promise<string> => {
    const { password = undefined, compression = true } = options

    if (password === '') {
      throw new Error('Password cannot be empty')
    }
    // createFileUpload checks it too, but checking here fails before the file is opened.
    assertValidCustomerReference(options.customerReference)

    const { compressFile, CompressionAlgorithm, encryptFile, EncryptionAlgorithm } =
      await import('@autonomys/auto-dag-data')
    const chunkSize = uploadChunkSize ?? UPLOAD_FILE_CHUNK_SIZE
    let bytesRead = 0
    let asyncIterable: AsyncIterable<Buffer> = countBytes(
      splitBuffers(
        file.read(),
        chunkSize < UPLOAD_FILE_CHUNK_SIZE ? chunkSize : UPLOAD_FILE_CHUNK_SIZE,
      ),
      (bytes) => {
        bytesRead += bytes
      },
    )

    if (compression) {
      asyncIterable = compressFile(asyncIterable, {
        level: 9,
        algorithm: CompressionAlgorithm.ZLIB,
      })
    }

    if (password) {
      asyncIterable = encryptFile(asyncIterable, password, {
        algorithm: EncryptionAlgorithm.AES_256_GCM,
      })
    }

    let bytesProduced = 0
    asyncIterable = countBytes(asyncIterable, (bytes) => {
      bytesProduced += bytes
    })

    const uploadOptions = {
      compression: compression
        ? {
            level: 9,
            algorithm: CompressionAlgorithm.ZLIB,
          }
        : undefined,
      encryption: password
        ? {
            algorithm: EncryptionAlgorithm.AES_256_GCM,
          }
        : undefined,
    }
    const fileUpload = await apiCalls.createFileUpload(api, {
      mimeType: file.mimeType ?? lookupMimeType(file.name),
      filename: file.name,
      uploadOptions,
      customerReference: options.customerReference,
    })

    // Compression and encryption change how many bytes are uploaded, and both read the
    // source ahead in blocks, so uploaded bytes are converted back to source bytes using
    // the ratio seen so far. That ratio is an estimate that can move backwards, so only
    // increases are reported, and 100 waits until the last chunk is uploaded.
    let lastProgress = 0
    await uploadFileChunks(api, fileUpload.id, asyncIterable, chunkSize, (uploadedBytes) => {
      const sourceBytes = (uploadedBytes / bytesProduced) * bytesRead
      const progress = progressToPercentage(sourceBytes, file.size)
      if (progress > lastProgress && progress < 100) {
        lastProgress = progress
        options.onProgress?.(progress)
      }
    })
    options.onProgress?.(100)

    const result = await apiCalls.completeUpload(api, { uploadId: fileUpload.id })

    return result.cid
  }

  const uploadFileFromBuffer = async (
    buffer: Buffer,
    name: string,
    options: UploadFileOptions = {},
    uploadChunkSize?: number,
  ): Promise<string> => {
    return uploadFile(
      { read: () => bufferToAsyncIterable(buffer), name, size: buffer.length },
      options,
      uploadChunkSize,
    )
  }

  const uploadObjectAsJSON = async (
    object: unknown,
    name?: string | undefined,
    options: UploadFileOptions = {},
    uploadChunkSize?: number,
  ): Promise<string> => {
    try {
      const json = Buffer.from(JSON.stringify(object))
      return uploadFile(
        {
          read: () => bufferToIterable(json),
          name: name || 'object.json',
          mimeType: 'application/json',
          size: json.length,
        },
        options,
        uploadChunkSize,
      )
    } catch {
      throw new Error('Failed to serialize object to JSON')
    }
  }

  const uploadFolderFromInput = async (
    fileList: FileList | File[],
    { uploadChunkSize, password, onProgress, customerReference }: UploadFolderOptions = {},
  ): Promise<string> => {
    if (password === '') {
      throw new Error('Password cannot be empty')
    }
    // Checked here as well because an encrypted folder is zipped before its upload is created.
    assertValidCustomerReference(customerReference)

    const files = Array.isArray(fileList) ? fileList : Array.from(fileList)
    if (files.length === 0) {
      throw new Error('No files to upload')
    }
    const fileTree = constructFromInput(files)

    // If password is provided, we zip the files and upload the zip file
    if (password) {
      const filesMap: Record<string, File> = Object.fromEntries(
        files.map((file) => [file.webkitRelativePath, file]),
      )
      const zipBlob = await constructZipBlobFromTreeAndPaths(fileTree, filesMap)
      const name = fileList[0].webkitRelativePath.split('/').filter(Boolean)[0]!

      return uploadFile(
        {
          read: () => fileToIterable(zipBlob),
          name: `${name}.zip`,
          mimeType: 'application/zip',
          size: zipBlob.size,
        },
        {
          password,
          compression: true,
          onProgress,
          customerReference,
        },
        uploadChunkSize,
      )
    }

    // Otherwise, we upload the files as a folder w/o compression or encryption
    const folderUpload = await apiCalls.createFolderUpload(api, {
      fileTree,
      customerReference,
    })

    let currentBytesUploaded = 0
    const totalSize = files.reduce((acc, file) => acc + file.size, 0)
    for (const file of files) {
      await uploadFileWithinFolderUpload(
        folderUpload.id,
        {
          read: () => fileToIterable(file),
          name: file.name,
          mimeType: lookupMimeType(file.name),
          size: file.size,
          path: file.webkitRelativePath,
        },
        uploadChunkSize,
        {
          onProgress: (progress) => {
            onProgress?.(progressToPercentage(currentBytesUploaded + progress, totalSize))
          },
        },
      )
      currentBytesUploaded += file.size
    }

    const result = await apiCalls.completeUpload(api, { uploadId: folderUpload.id })

    return result.cid
  }

  const uploadFileWithinFolderUpload = async (
    uploadId: string,
    file: GenericFileWithinFolder,
    uploadChunkSize?: number,
    options: Pick<UploadFileOptions, 'onProgress'> = {},
  ): Promise<string> => {
    const fileUpload = await apiCalls.createFileUploadWithinFolderUpload(api, {
      uploadId,
      name: file.name,
      mimeType: file.mimeType,
      relativeId: file.path,
      uploadOptions: {},
    })

    await uploadFileChunks(api, fileUpload.id, file.read(), uploadChunkSize, options.onProgress)

    const result = await apiCalls.completeUpload(api, { uploadId: fileUpload.id })

    return result.cid
  }

  const downloadFile = async (cid: string, password?: string): Promise<AsyncIterable<Buffer>> => {
    const { decompressFile, CompressionAlgorithm, EncryptionAlgorithm, decryptFile } =
      await import('@autonomys/auto-dag-data')

    const metadata = await apiCalls.getObjectMetadata(api, { cid })

    if (metadata.uploadOptions?.encryption && !password) {
      throw new Error('Password is required to decrypt the file')
    }

    let iterable = asyncFromStream(await apiCalls.downloadObject(api, { cid }))
    if (metadata.uploadOptions?.encryption && password) {
      iterable = decryptFile(iterable, password, {
        algorithm: EncryptionAlgorithm.AES_256_GCM,
      })
    }

    if (metadata.type === 'file' && metadata.uploadOptions?.compression) {
      iterable = decompressFile(iterable, {
        algorithm: CompressionAlgorithm.ZLIB,
      })
    }

    return iterable
  }

  const getPendingCredits = async (): Promise<{ upload: number; download: number }> => {
    const account = await apiCalls.getMe(api)
    return {
      upload: account.pendingUploadCredits,
      download: account.pendingDownloadCredits,
    }
  }

  const getSubscriptionInfo = async (): Promise<SubscriptionInfo> => {
    const account = await apiCalls.getMe(api)

    return {
      id: account.id,
      organizationId: account.organizationId,
      uploadLimit: account.uploadLimit,
      downloadLimit: account.downloadLimit,
      granularity: account.model,
      pendingUploadCredits: account.pendingUploadCredits,
      pendingDownloadCredits: account.pendingDownloadCredits,
    }
  }

  const getStoragePrice = () => apiCalls.getStoragePrice(api)

  const getPaymentContractInfo = () => apiCalls.getPaymentContractInfo(api)

  const createPaymentIntent = (sizeBytes: number | bigint) =>
    apiCalls.createPaymentIntent(api, sizeBytes)

  const getUsdcPaymentTarget = () => apiCalls.getUsdcPaymentTarget(api)

  const createUsdcPaymentIntent = (sizeBytes: number | bigint) =>
    apiCalls.createUsdcPaymentIntent(api, sizeBytes)

  const watchPaymentTransaction = (intentId: string, txHash: string) =>
    apiCalls.watchPaymentTransaction(api, intentId, txHash)

  const getPaymentIntentStatus = (intentId: string) =>
    apiCalls.getPaymentIntentStatus(api, intentId)

  const waitForPaymentCompletion = (intentId: string, options?: PollOptions) =>
    apiCalls.waitForPaymentCompletion(api, intentId, options)

  const getCreditSummary = () => apiCalls.getCreditSummary(api)

  const getCreditBatches = () => apiCalls.getCreditBatches(api)

  const getExpiringCreditBatches = () => apiCalls.getExpiringCreditBatches(api)

  const publishObject = async (cid: string): Promise<string> => {
    const result = await apiCalls.publishObject(api, { cid })

    return publicDownloadUrl(api, result.result)
  }

  const unpublishObject = (cid: string): Promise<void> => apiCalls.unpublishObject(api, { cid })

  const getMyFiles = async (
    page: number,
    limit: number = 100,
  ): Promise<PaginatedResult<ObjectSummary>> => {
    const result = await apiCalls.getRoots(api, {
      scope: Scope.User,
      limit,
      offset: page * limit,
    })

    return result
  }

  const searchByNameOrCIDInMyFiles = async (value: string): Promise<ObjectSummary[]> => {
    const results = await apiCalls.searchByNameOrCID(api, { value, scope: Scope.User })

    const summaries = await Promise.all(
      results.map(async (e) => apiCalls.getObjectSummary(api, { cid: e.cid })),
    )

    return summaries
  }

  const searchByNameOrCID = async (value: string): Promise<ObjectSummary[]> => {
    const results = await apiCalls.searchByNameOrCID(api, { value, scope: Scope.Global })

    const summaries = await Promise.all(
      results.map(async (e) => apiCalls.getObjectSummary(api, { cid: e.cid })),
    )

    return summaries
  }

  const me = () => apiCalls.getMe(api)

  return {
    me,
    uploadFileFromInput,
    uploadFile,
    uploadFileFromBuffer,
    uploadObjectAsJSON,
    uploadFolderFromInput,
    uploadFileWithinFolderUpload,
    downloadFile,
    getPendingCredits,
    getSubscriptionInfo,
    getStoragePrice,
    getPaymentContractInfo,
    createPaymentIntent,
    getUsdcPaymentTarget,
    createUsdcPaymentIntent,
    watchPaymentTransaction,
    getPaymentIntentStatus,
    waitForPaymentCompletion,
    getCreditSummary,
    getCreditBatches,
    getExpiringCreditBatches,
    publishObject,
    unpublishObject,
    getMyFiles,
    searchByNameOrCIDInMyFiles,
    searchByNameOrCID,
    sendAPIRequest: api.sendAPIRequest,
    sendDownloadRequest: api.sendDownloadRequest,
    getAsyncDownloads: () => apiCalls.getAsyncDownloads(api),
    createAsyncDownload: (cid: string) => apiCalls.createAsyncDownload(api, cid),
    getAsyncDownload: (downloadId: string) => apiCalls.getAsyncDownload(api, downloadId),
    dismissAsyncDownload: (downloadId: string) => apiCalls.dismissAsyncDownload(api, downloadId),
    isFileCached: (cid: string) =>
      apiCalls.downloadStatus(api, cid).then((e) => e.status === DownloadStatus.Cached),
    reportFile: (cid: string) => apiCalls.reportObject(api, { cid }),
    reportObject: (cid: string) => apiCalls.reportObject(api, { cid }),
    banObject: (cid: string) => apiCalls.banObject(api, { cid }),
    dismissReport: (cid: string) => apiCalls.dismissReport(api, { cid }),
    getToBeReviewedList: (limit: number = 100, offset: number = 0) =>
      apiCalls.getToBeReviewedList(api, { limit, offset }),
    baseUrl: api.baseUrl,
    downloadBaseUrl: api.downloadBaseUrl,
  }
}
