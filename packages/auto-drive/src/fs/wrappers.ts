import { fileToIterable } from '@autonomys/asynchronous'
import fs from 'fs'
import path from 'path'
import { apiCalls } from '../api/index'
import { GenericFileWithinFolder } from '../api/models/file'
import { constructFromFileSystemEntries, FolderTree } from '../api/models/folderTree'
import { AutoDriveApi, UploadFileOptions, UploadFolderOptions } from '../api/types'
import { assertValidCustomerReference } from '../utils/customerReference'
import { lookupMimeType } from '../utils/mimeType'
import { progressToPercentage } from '../utils/misc'
import { constructZipFromTreeAndFileSystemPaths, getFiles } from './utils'

const toPosixPath = (filePath: string): string =>
  path.sep === '\\' ? filePath.replace(/^[A-Za-z]:/, '').replace(/\\/g, '/') : filePath

/**
 * Uploads a file to the server with optional encryption and compression.
 *
 * This function reads a file from the specified file path, optionally encrypts it
 * using the provided password, and compresses it using the specified algorithm if requested.
 * It then uploads the file in chunks to the server, creating an upload session and
 * completing it once all chunks have been successfully uploaded.
 *
 * @param {AutoDriveApi} api - The API instance used to send requests.
 * @param {string} filePath - The path to the file to be uploaded.
 * @param {UploadFileOptions} options - Options for the upload process.
 * @param {string} [options.password] - The password for encryption (optional).
 * @param {boolean} [options.compression=true] - Whether to compress the file (optional).
 * @param {string} [options.customerReference] - Your reference for the customer the upload is for (optional).
 * @param {number} [uploadChunkSize] - The size of each chunk to upload (optional).
 * @returns {PromisedObservable<UploadFileStatus>} - An observable that emits the upload status.
 * @throws {Error} - Throws an error if the upload fails at any stage.
 */
export const uploadFileFromFilepath = (
  api: AutoDriveApi,
  filePath: string,
  options: UploadFileOptions = {},
  uploadChunkSize?: number,
): Promise<string> => {
  const { password = undefined, compression = true, onProgress, customerReference } = options
  const name = path.posix.basename(toPosixPath(filePath))

  return api.uploadFile(
    {
      read: () => fs.createReadStream(filePath),
      name,
      mimeType: lookupMimeType(name),
      size: fs.statSync(filePath).size,
    },
    {
      password,
      compression,
      onProgress,
      customerReference,
    },
    uploadChunkSize,
  )
}

/**
 * Uploads an entire folder to the server.
 *
 * This function retrieves all files within the specified folder,
 * constructs a file tree representation, and initiates the upload
 * process. It also handles optional compression and encryption of the files during
 * the upload.
 *
 * If a password is provided, the files will be zipped before uploading.
 *
 * The root of the uploaded tree is the folder's own name (`site` for
 * `/home/alice/projects/site`), for absolute and relative paths alike, so the
 * local directories above it are not uploaded. Symbolic links inside the
 * folder are skipped, not followed: a link can point anywhere on the disk, and
 * Auto Drive has no way to store the link itself. A link passed as
 * `folderPath` is followed, since the caller chose it. An empty folder is
 * uploaded as an empty folder with its own name.
 *
 * @param {AutoDriveApi} api - The API instance used to send requests.
 * @param {string} folderPath - The path of the folder to be uploaded.
 * @param {Object} options - Optional parameters for the upload.
 * @param {number} [options.uploadChunkSize] - The size of each chunk to be uploaded.
 * @param {string} [options.password] - An optional password for encrypting the files.
 * @param {string} [options.customerReference] - Your reference for the customer the upload is for (optional).
 * @returns {Promise<PromisedObservable<UploadFileStatus | UploadFolderStatus>>} - A promise that resolves to an observable that tracks the upload progress.
 * @throws {Error} - Throws an error if `folderPath` is not a folder (use
 * `uploadFileFromFilepath` for a file), or if the upload fails at any stage.
 */
export const uploadFolderFromFolderPath = async (
  api: AutoDriveApi,
  folderPath: string,
  { uploadChunkSize, password, onProgress, customerReference }: UploadFolderOptions = {},
): Promise<Promise<string>> => {
  if (password === '') {
    throw new Error('Password cannot be empty')
  }
  // Checked here as well because an encrypted folder is zipped before its upload is created.
  assertValidCustomerReference(customerReference)

  const files = await getFiles(folderPath)
  const folder = toPosixPath(path.resolve(folderPath))
  const folderName = path.posix.basename(folder)
  const parent = path.posix.dirname(folder)
  const entries = files.map((file) => path.posix.relative(parent, toPosixPath(path.resolve(file))))
  // With no entries the tree builder returns its `root` placeholder, so an empty
  // folder (or one with only links) is built here with the folder's own name.
  const fileTree: FolderTree =
    entries.length > 0
      ? constructFromFileSystemEntries(entries)
      : { name: folderName, type: 'folder', children: [], id: `/${folderName}` }

  // A file path gives a tree that is a single file, which the server rejects
  // with a 400 and the zip of an encrypted upload cannot be built from.
  if (fileTree.type === 'file') {
    throw new Error(
      `Not a folder: ${folderPath}. Use uploadFileFromFilepath to upload a single file`,
    )
  }

  if (password) {
    const filesMap = Object.fromEntries(files.map((file, index) => [entries[index], file]))
    const zipBlob = await constructZipFromTreeAndFileSystemPaths(fileTree, filesMap)
    return api.uploadFile(
      {
        read: () => fileToIterable(zipBlob),
        name: `${folderName}.zip`,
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

  const folderUpload = await apiCalls.createFolderUpload(api, {
    fileTree,
    customerReference,
  })

  const genericFiles: GenericFileWithinFolder[] = files.map((file, index) => {
    const name = path.posix.basename(entries[index])
    return {
      read: () => fs.createReadStream(file),
      name,
      mimeType: lookupMimeType(name),
      size: fs.statSync(file).size,
      path: entries[index],
    }
  })

  const totalSize = genericFiles.reduce((acc, file) => acc + file.size, 0)
  let progress = 0
  for (const file of genericFiles) {
    await api.uploadFileWithinFolderUpload(folderUpload.id, file, uploadChunkSize, {
      onProgress: (uploadedBytes) => {
        onProgress?.(progressToPercentage(progress + uploadedBytes, totalSize))
      },
    })
    progress += file.size
  }

  const result = await apiCalls.completeUpload(api, { uploadId: folderUpload.id })

  return result.cid
}
