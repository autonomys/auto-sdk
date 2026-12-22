import { WriteStream, createReadStream } from 'fs'
import fs from 'fs/promises'
import JSZip from 'jszip'
import path from 'path'
import { FolderTree, FolderTreeFolder } from '../api/models/folderTree'

/**
 * Lists the files under a folder, or returns the path itself if it is a file.
 *
 * The path the caller passes is followed if it is a link, but symbolic links
 * inside the folder are skipped (`lstat`, not `stat`): following them would
 * read files from outside the folder, and a link loop would fail with `ELOOP`.
 * Only regular files are listed: a socket fails when it is read and a named
 * pipe blocks until something writes to it.
 */
export const getFiles = async (folderPath: string): Promise<string[]> => {
  const stat = await fs.stat(folderPath)

  return stat.isDirectory() ? getFilesWithin(folderPath) : [folderPath]
}

const getFilesWithin = async (folderPath: string): Promise<string[]> => {
  const files = await fs.readdir(folderPath)
  const promises = files.map(async (file) => {
    const filePath = path.join(folderPath, file)
    const stat = await fs.lstat(filePath)

    if (stat.isDirectory()) {
      return getFilesWithin(filePath)
    }
    return stat.isFile() ? [filePath] : []
  })
  const allFiles = await Promise.all(promises)
  return allFiles.flat()
}

export const createWriteStreamAdapter = (
  nodeWriteStream: WriteStream,
): WritableStream<Uint8Array> => {
  return new WritableStream({
    write(chunk) {
      return new Promise((resolve, reject) => {
        nodeWriteStream.write(chunk, (err) => {
          if (err) {
            reject(err)
          } else {
            resolve()
          }
        })
      })
    },
    close() {
      nodeWriteStream.end()
    },
    abort(err) {
      nodeWriteStream.destroy(err)
    },
  })
}

const addFilesFromFilepathsToZip = (
  folder: JSZip,
  folderNode: FolderTreeFolder,
  files: Record<string, string>,
) => {
  folderNode.children.forEach((child) => {
    if (child.type === 'file') {
      const file = files[child.id]
      if (typeof file === 'string') {
        folder.file(child.name, createReadStream(file))
      } else {
        folder.file(child.name, file)
      }
    } else if (child.type === 'folder') {
      const subFolder = folder.folder(child.name)
      if (!subFolder) {
        throw new Error('Failed to create folder in zip')
      }
      addFilesFromFilepathsToZip(subFolder, child as FolderTreeFolder, files)
    }
  })
}

export const constructZipFromTreeAndFileSystemPaths = async (
  tree: FolderTree,
  files: Record<string, string>,
) => {
  if (tree.type === 'file') {
    throw new Error('Cannot construct zip from file')
  }

  const zip = new JSZip()
  addFilesFromFilepathsToZip(zip, tree as FolderTreeFolder, files)

  return zip.generateAsync({ type: 'blob' })
}
