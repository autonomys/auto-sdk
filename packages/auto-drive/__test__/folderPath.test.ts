import fs from 'fs'
import net from 'net'
import os from 'os'
import path from 'path'
import { apiCalls } from '../src/api/calls/index'
import { FolderTree, FolderTreeFolder } from '../src/api/models/folderTree'
import { AutoDriveApi } from '../src/api/types'
import * as fsUtils from '../src/fs/utils'
import { uploadFolderFromFolderPath } from '../src/fs/wrappers'

// Real folders on disk: `<tmp>/projects/site` with a file and a subfolder.
// Symbolic links are created only in the tests that need them, since Windows
// needs extra rights to create them.
let tmp: string
let site: string

beforeAll(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'auto-drive-folder-')))
  site = path.join(tmp, 'projects', 'site')
  fs.mkdirSync(path.join(site, 'css'), { recursive: true })
  fs.writeFileSync(path.join(site, 'index.html'), '<h1>hi</h1>')
  fs.writeFileSync(path.join(site, 'css', 'main.css'), 'h1 {}')
})

afterAll(() => {
  fs.rmSync(tmp, { recursive: true, force: true })
})

// A copy of `site` named `name` with links to a file and a folder outside it,
// and a link loop.
const createFolderWithLinks = (name: string) => {
  const folder = path.join(tmp, 'projects', name)
  fs.cpSync(site, folder, { recursive: true })

  const outside = path.join(tmp, `outside-${name}`)
  fs.mkdirSync(outside)
  fs.writeFileSync(path.join(outside, 'id_rsa'), 'secret')
  fs.symlinkSync(path.join(outside, 'id_rsa'), path.join(folder, 'key'))
  fs.symlinkSync(outside, path.join(folder, 'link-to-outside'))
  fs.symlinkSync(path.join(folder, 'loop'), path.join(folder, 'loop'))
  return folder
}

// A socket is created with a path only on POSIX; on Windows `listen` creates a named pipe.
const itWithSockets = process.platform === 'win32' ? it.skip : it

// Runs `test` on a copy of `site` named `name` with a socket in it. The copy goes in
// its own short temp dir: a socket path is limited to 104 bytes on macOS, and the
// default TMPDIR there is already long.
const withSocketFolder = async (name: string, test: (folder: string) => Promise<void>) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's'))
  const folder = path.join(dir, name)
  fs.cpSync(site, folder, { recursive: true })
  const socketPath = path.join(folder, 'sock')
  const server = net.createServer()
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(socketPath, resolve)
  })

  try {
    expect(fs.lstatSync(socketPath).isSocket()).toBe(true)
    await test(folder)
  } finally {
    await new Promise((resolve) => server.close(resolve))
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

const sorted = (files: string[]) => [...files].sort()

describe('getFiles', () => {
  it('skips symbolic links inside the folder, also link loops', async () => {
    const folder = createFolderWithLinks('with-links')

    const files = await fsUtils.getFiles(folder)

    expect(sorted(files)).toEqual([
      path.join(folder, 'css', 'main.css'),
      path.join(folder, 'index.html'),
    ])
  })

  it('follows the folder path itself when it is a link', async () => {
    const link = path.join(tmp, 'site-link')
    fs.symlinkSync(site, link)

    const files = await fsUtils.getFiles(link)

    expect(sorted(files)).toEqual([
      path.join(link, 'css', 'main.css'),
      path.join(link, 'index.html'),
    ])
  })

  itWithSockets('skips sockets inside the folder', async () => {
    await withSocketFolder('with-socket', async (folder) => {
      const files = await fsUtils.getFiles(folder)

      expect(sorted(files)).toEqual([
        path.join(folder, 'css', 'main.css'),
        path.join(folder, 'index.html'),
      ])
    })
  })
})

describe('uploadFolderFromFolderPath', () => {
  const mockApi = {
    uploadFile: jest.fn(),
    uploadFileWithinFolderUpload: jest.fn(),
    sendAPIRequest: jest.fn(),
    sendDownloadRequest: jest.fn(),
  } as unknown as AutoDriveApi

  beforeEach(() => {
    jest.mocked(mockApi.uploadFile).mockResolvedValue('uploaded-cid')
    jest.mocked(mockApi.uploadFileWithinFolderUpload).mockResolvedValue('file-cid')
  })

  afterEach(() => {
    jest.restoreAllMocks()
    jest.clearAllMocks()
  })

  const upload = async (folderPath: string) => {
    const createFolderUpload = jest
      .spyOn(apiCalls, 'createFolderUpload')
      .mockResolvedValue({ id: 'folder-upload-id' } as never)
    jest.spyOn(apiCalls, 'completeUpload').mockResolvedValue({ cid: 'folder-cid' })

    await uploadFolderFromFolderPath(mockApi, folderPath)

    const fileTree = createFolderUpload.mock.calls[0][1].fileTree
    const paths = jest
      .mocked(mockApi.uploadFileWithinFolderUpload)
      .mock.calls.map(([, file]) => file.path)
    return { fileTree, paths }
  }

  // Every name and id in the tree, to check that no local directory is in it.
  const namesAndIds = (node: FolderTree): string[] =>
    node.type === 'folder'
      ? [node.name, node.id, ...(node as FolderTreeFolder).children.flatMap(namesAndIds)]
      : [node.name, node.id]

  it.each([
    ['an absolute path', () => site],
    ['a relative path of several segments', () => path.relative(process.cwd(), site)],
    ['a path with a trailing slash', () => `${site}/`],
  ])('uses the folder name as the root for %s', async (_, folderPath) => {
    const { fileTree, paths } = await upload(folderPath())

    expect(fileTree).toMatchObject({ name: 'site', type: 'folder' })
    expect(sorted(paths)).toEqual(['site/css/main.css', 'site/index.html'])
    for (const value of namesAndIds(fileTree)) {
      expect(value).not.toContain(path.basename(tmp))
      expect(value).not.toContain('projects')
    }
  })

  it('does not upload the targets of symbolic links', async () => {
    const { paths } = await upload(createFolderWithLinks('upload-links'))

    expect(paths).not.toContainEqual(expect.stringContaining('id_rsa'))
    expect(paths).not.toContainEqual(expect.stringContaining('key'))
    expect(paths).not.toContainEqual(expect.stringContaining('loop'))
  })

  it('uploads an empty folder with its own name, not as root', async () => {
    const empty = path.join(tmp, 'projects', 'empty')
    fs.mkdirSync(empty)

    const { fileTree, paths } = await upload(empty)

    expect(fileTree).toEqual({ name: 'empty', type: 'folder', children: [], id: '/empty' })
    expect(paths).toEqual([])
  })

  it('uploads a folder with only links with its own name, not as root', async () => {
    const onlyLinks = path.join(tmp, 'projects', 'only-links')
    fs.mkdirSync(onlyLinks)
    fs.symlinkSync(path.join(site, 'index.html'), path.join(onlyLinks, 'index.html'))

    const { fileTree, paths } = await upload(onlyLinks)

    expect(fileTree).toEqual({
      name: 'only-links',
      type: 'folder',
      children: [],
      id: '/only-links',
    })
    expect(paths).toEqual([])
  })

  it.each([
    ['without a password', undefined],
    ['with a password', 'secret'],
  ])('rejects a file path %s before anything is uploaded', async (_, password) => {
    const createFolderUpload = jest.spyOn(apiCalls, 'createFolderUpload')
    const zipSpy = jest.spyOn(fsUtils, 'constructZipFromTreeAndFileSystemPaths')
    const file = path.join(site, 'index.html')

    await expect(uploadFolderFromFolderPath(mockApi, file, { password })).rejects.toThrow(
      `Not a folder: ${file}. Use uploadFileFromFilepath to upload a single file`,
    )
    expect(createFolderUpload).not.toHaveBeenCalled()
    expect(zipSpy).not.toHaveBeenCalled()
    expect(mockApi.uploadFile).not.toHaveBeenCalled()
  })

  itWithSockets('does not upload sockets inside the folder', async () => {
    await withSocketFolder('upload-socket', async (folder) => {
      const { fileTree, paths } = await upload(folder)

      expect(sorted(paths)).toEqual(['upload-socket/css/main.css', 'upload-socket/index.html'])
      expect(namesAndIds(fileTree)).not.toContain('sock')
    })
  })

  it('uses the same relative keys for the files map of an encrypted upload', async () => {
    const zipSpy = jest
      .spyOn(fsUtils, 'constructZipFromTreeAndFileSystemPaths')
      .mockResolvedValue(new Blob(['zip-bytes']))

    await uploadFolderFromFolderPath(mockApi, site, { password: 'secret' })

    expect(zipSpy).toHaveBeenCalledWith(expect.objectContaining({ name: 'site' }), {
      'site/css/main.css': path.join(site, 'css', 'main.css'),
      'site/index.html': path.join(site, 'index.html'),
    })
    expect(mockApi.uploadFile).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'site.zip' }),
      expect.any(Object),
      undefined,
    )
  })
})
