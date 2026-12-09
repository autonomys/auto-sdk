import fs from 'fs'
import os from 'os'
import path from 'path'
import { apiCalls } from '../src/api/calls/index'
import { FolderTree, FolderTreeFolder } from '../src/api/models/folderTree'
import { AutoDriveApi } from '../src/api/types'
import * as fsUtils from '../src/fs/utils'
import { uploadFolderFromFolderPath } from '../src/fs/wrappers'

// Real folders on disk: `<tmp>/projects/site` with a file, a subfolder, links
// to a file and a folder outside it, and a link loop.
let tmp: string
let site: string

beforeAll(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'auto-drive-folder-')))
  site = path.join(tmp, 'projects', 'site')
  fs.mkdirSync(path.join(site, 'css'), { recursive: true })
  fs.writeFileSync(path.join(site, 'index.html'), '<h1>hi</h1>')
  fs.writeFileSync(path.join(site, 'css', 'main.css'), 'h1 {}')

  const outside = path.join(tmp, 'outside')
  fs.mkdirSync(outside)
  fs.writeFileSync(path.join(outside, 'id_rsa'), 'secret')
  fs.symlinkSync(path.join(outside, 'id_rsa'), path.join(site, 'key'))
  fs.symlinkSync(outside, path.join(site, 'link-to-outside'))
  fs.symlinkSync(path.join(site, 'loop'), path.join(site, 'loop'))
})

afterAll(() => {
  fs.rmSync(tmp, { recursive: true, force: true })
})

const sorted = (files: string[]) => [...files].sort()

describe('getFiles', () => {
  it('skips symbolic links inside the folder, also link loops', async () => {
    const files = await fsUtils.getFiles(site)

    expect(sorted(files)).toEqual([
      path.join(site, 'css', 'main.css'),
      path.join(site, 'index.html'),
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
    const { paths } = await upload(site)

    expect(paths).not.toContainEqual(expect.stringContaining('id_rsa'))
    expect(paths).not.toContainEqual(expect.stringContaining('key'))
    expect(paths).not.toContainEqual(expect.stringContaining('loop'))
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
