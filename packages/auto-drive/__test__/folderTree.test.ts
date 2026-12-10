import {
  constructFromFileSystemEntries,
  FolderTree,
  FolderTreeFolder,
} from '../src/api/models/folderTree'

const collectFolderIds = (tree: FolderTree): string[] =>
  tree.type === 'folder' ? [tree.id, ...tree.children.flatMap(collectFolderIds)] : []

describe('constructFromFileSystemEntries', () => {
  it('builds folder ids from the full path', () => {
    const tree = constructFromFileSystemEntries(['repo/a/x/lib/one.txt', 'repo/b/x/lib/two.txt'])

    expect(tree).toEqual({
      name: 'repo',
      type: 'folder',
      id: '/repo',
      children: [
        {
          name: 'a',
          type: 'folder',
          id: 'repo/a',
          children: [
            {
              name: 'x',
              type: 'folder',
              id: 'repo/a/x',
              children: [
                {
                  name: 'lib',
                  type: 'folder',
                  id: 'repo/a/x/lib',
                  children: [{ name: 'one.txt', type: 'file', id: 'repo/a/x/lib/one.txt' }],
                },
              ],
            },
          ],
        },
        {
          name: 'b',
          type: 'folder',
          id: 'repo/b',
          children: [
            {
              name: 'x',
              type: 'folder',
              id: 'repo/b/x',
              children: [
                {
                  name: 'lib',
                  type: 'folder',
                  id: 'repo/b/x/lib',
                  children: [{ name: 'two.txt', type: 'file', id: 'repo/b/x/lib/two.txt' }],
                },
              ],
            },
          ],
        },
      ],
    })
  })

  it('gives different ids to deep folders with the same name and parent name', () => {
    const tree = constructFromFileSystemEntries([
      'project/node_modules/foo/dist/esm/index.js',
      'project/node_modules/bar/dist/esm/index.js',
      'project/packages/foo/src/lib/a.ts',
      'project/packages/bar/src/lib/b.ts',
    ])

    const ids = collectFolderIds(tree)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toEqual(
      expect.arrayContaining([
        'project/node_modules/foo/dist/esm',
        'project/node_modules/bar/dist/esm',
        'project/packages/foo/src/lib',
        'project/packages/bar/src/lib',
      ]),
    )
  })

  it('keeps the leading slash on top-level folder ids when there are several roots', () => {
    const tree = constructFromFileSystemEntries(['a.txt', 'b/c/d.txt']) as FolderTreeFolder

    expect(tree.id).toBe('root')
    expect(tree.children).toEqual([
      { name: 'a.txt', type: 'file', id: 'a.txt' },
      {
        name: 'b',
        type: 'folder',
        id: '/b',
        children: [
          {
            name: 'c',
            type: 'folder',
            id: 'b/c',
            children: [{ name: 'd.txt', type: 'file', id: 'b/c/d.txt' }],
          },
        ],
      },
    ])
  })
})
