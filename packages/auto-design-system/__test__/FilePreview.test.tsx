import type {
  EncryptionAlgorithm,
  OffchainFileMetadata,
  OffchainFolderMetadata,
} from '@autonomys/auto-dag-data'
import type { NetworkId } from '@autonomys/auto-utils/constants'
import { fireEvent, render, screen } from '@testing-library/react'
import React from 'react'
import { FilePreview, FilePreviewProps } from '../src/components/common/FilePreview'
import { MAX_TEXT_PREVIEW_CHARS } from '../src/components/common/FilePreview/TextViewer'

const fileMetadata = (
  name: string,
  mimeType: string,
  overrides: Partial<OffchainFileMetadata> = {},
): OffchainFileMetadata => ({
  type: 'file',
  dataCid: 'bafkr6ie2v2ngfapexample',
  name,
  mimeType,
  totalSize: BigInt(64),
  totalChunks: 1,
  chunks: [],
  ...overrides,
})

const encryption = { algorithm: 'AES_256_GCM' as EncryptionAlgorithm }

const preview = (props: Partial<FilePreviewProps> & Pick<FilePreviewProps, 'metadata'>) => (
  <FilePreview
    network={'mainnet' as NetworkId}
    loading={false}
    file={null}
    error={null}
    decryptionError={null}
    textContent={null}
    gatewayUrl={null}
    isFilePreview
    handleDecrypt={jest.fn()}
    {...props}
  />
)

const renderPreview = (props: Parameters<typeof preview>[0]) => render(preview(props))

describe('FilePreview text files', () => {
  it.each([
    ['snippet.ts', 'text/plain', 'if (a < b && c) <div>x</div>\n'],
    ['page.html', 'text/html', '<img src=x onerror="alert(1)"><script>alert(2)</script>'],
    ['notes.md', 'text/markdown', 'Fish &amp; chips &lt;3'],
    // The MIME types lookupMimeType gives these extensions
    ['index.ts', 'video/mp2t', 'const n: number = 1\n'],
    ['main.rs', 'application/rls-services+xml', 'fn main() {}\n'],
  ])('shows the contents of %s exactly as written', (name, mimeType, textContent) => {
    const { container } = renderPreview({
      metadata: fileMetadata(name, mimeType),
      gatewayUrl: 'https://gateway.example/file',
      textContent,
    })

    const code = container.querySelector('pre code')
    expect(code?.textContent).toBe(textContent)
    expect(code?.children).toHaveLength(0)
    expect(container.querySelector('video')).toBeNull()
  })

  it('says an empty file is empty rather than not previewable', () => {
    renderPreview({
      metadata: fileMetadata('empty.txt', 'text/plain'),
      gatewayUrl: 'https://gateway.example/file',
      textContent: '',
    })

    expect(screen.getByText('File is empty')).toBeTruthy()
    expect(screen.queryByText('File is not previewable')).toBeNull()
  })

  it('shows only the start of a very large file', () => {
    const { container } = renderPreview({
      metadata: fileMetadata('huge.log', 'text/plain'),
      gatewayUrl: 'https://gateway.example/file',
      textContent: 'a'.repeat(MAX_TEXT_PREVIEW_CHARS + 1),
    })

    expect(container.querySelector('pre code')?.textContent).toHaveLength(MAX_TEXT_PREVIEW_CHARS)
    expect(screen.getByText(/Preview truncated to the first 200,000/)).toBeTruthy()
  })

  it('does not cut an emoji in half at the limit', () => {
    const beforeEmoji = 'a'.repeat(MAX_TEXT_PREVIEW_CHARS - 1)
    const { container } = renderPreview({
      metadata: fileMetadata('huge.log', 'text/plain'),
      gatewayUrl: 'https://gateway.example/file',
      textContent: `${beforeEmoji}🚀`,
    })

    // Not toBe on the strings: a failure would print all 200,000 characters
    expect(container.querySelector('pre code')?.textContent === beforeEmoji).toBe(true)
  })

  it('shows only the start of a very large file that is not valid JSON', async () => {
    const text = 'a'.repeat(MAX_TEXT_PREVIEW_CHARS + 1)
    const { container } = renderPreview({
      metadata: fileMetadata('huge.json', 'application/json'),
      gatewayUrl: 'https://gateway.example/file',
      // jsdom's Blob has no text()
      file: { text: async () => text } as Blob,
    })

    expect(await screen.findAllByText(/Preview truncated to the first 200,000/)).toHaveLength(1)
    expect(container.querySelector('pre code')?.textContent).toHaveLength(MAX_TEXT_PREVIEW_CHARS)
  })
})

describe('FilePreview audio and video', () => {
  it.each([
    // A name with no dot counts as its own extension, so `Go` matches `go`
    ['Go', 'audio/mpeg', 'audio'],
    ['track.go', 'audio/mpeg', 'audio'],
    ['song.mp3', 'text/plain', 'audio'],
    ['clip.mp4', 'text/plain', 'video'],
  ])('plays %s typed %s even with its text loaded', (name, mimeType, player) => {
    const { container } = renderPreview({
      metadata: fileMetadata(name, mimeType),
      gatewayUrl: 'https://gateway.example/file',
      textContent: 'ID3 binary',
    })

    expect(container.querySelector(player)).not.toBeNull()
    expect(container.querySelector('pre')).toBeNull()
  })
})

describe('FilePreview images', () => {
  it('uses the file name as written for the alt text', () => {
    renderPreview({
      metadata: fileMetadata('Tom & Jerry <1>.png', 'image/png'),
      gatewayUrl: 'https://gateway.example/file',
    })

    expect(screen.getByRole('img').getAttribute('alt')).toBe('Tom & Jerry <1>.png')
  })
})

describe('FilePreview blob URLs', () => {
  const encryptedImage = fileMetadata('photo.png', 'image/png', { uploadOptions: { encryption } })
  let nextUrl = 0

  beforeEach(() => {
    nextUrl = 0
    // jsdom has no object URLs
    URL.createObjectURL = jest.fn(() => `blob:test/${++nextUrl}`)
    URL.revokeObjectURL = jest.fn()
  })

  it('makes one URL per file and revokes it once it is no longer shown', () => {
    const first = new Blob(['first'])
    const { rerender, unmount } = renderPreview({
      metadata: encryptedImage,
      file: first,
      isDecrypted: true,
    })
    expect(screen.getByRole('img').getAttribute('src')).toBe('blob:test/1')

    // A parent that rebuilds metadata on every render must not mint new URLs
    rerender(preview({ metadata: { ...encryptedImage }, file: first, isDecrypted: true }))
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1)
    expect(URL.revokeObjectURL).not.toHaveBeenCalled()

    rerender(preview({ metadata: encryptedImage, file: new Blob(['second']), isDecrypted: true }))
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test/1')
    expect(screen.getByRole('img').getAttribute('src')).toBe('blob:test/2')

    unmount()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test/2')
  })
})

describe('FilePreview folders', () => {
  const folder: OffchainFolderMetadata = {
    type: 'folder',
    dataCid: 'bafkr6ifolderexample',
    name: 'docs',
    totalSize: BigInt(64),
    totalFiles: 1,
    children: [{ type: 'file', cid: 'bafkr6ichildexample', name: 'a.txt', totalSize: BigInt(64) }],
    uploadOptions: {},
  }

  it('links children to the current network', () => {
    const { rerender } = renderPreview({ metadata: folder })
    rerender(preview({ metadata: folder, network: 'taurus' as NetworkId }))

    expect(screen.getByRole('link').getAttribute('href')).toBe(
      '/taurus/drive/metadata/bafkr6ichildexample',
    )
  })
})

describe('FilePreview password prompt', () => {
  const encryptedMetadata = fileMetadata('secret.txt', 'text/plain', {
    uploadOptions: { encryption },
  })

  it('only confirms once a password has been typed', () => {
    const handleDecrypt = jest.fn()
    renderPreview({ metadata: encryptedMetadata, handleDecrypt })

    fireEvent.click(screen.getByRole('button', { name: 'Decrypt File' }))
    const confirm = screen.getByRole('button', { name: 'Confirm' })
    expect(confirm).toHaveProperty('disabled', true)

    fireEvent.click(confirm)
    expect(handleDecrypt).not.toHaveBeenCalled()

    fireEvent.change(screen.getByPlaceholderText('Enter Password'), {
      target: { value: 'correct horse' },
    })
    expect(confirm).toHaveProperty('disabled', false)

    fireEvent.click(confirm)
    expect(handleDecrypt).toHaveBeenCalledTimes(1)
    expect(handleDecrypt).toHaveBeenCalledWith('correct horse')
  })

  it('forgets a typed password when the prompt is dismissed', () => {
    renderPreview({ metadata: encryptedMetadata })

    fireEvent.click(screen.getByRole('button', { name: 'Decrypt File' }))
    fireEvent.change(screen.getByPlaceholderText('Enter Password'), {
      target: { value: 'correct horse' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))

    fireEvent.click(screen.getByRole('button', { name: 'Decrypt File' }))
    expect(screen.getByPlaceholderText('Enter Password')).toHaveProperty('value', '')
    expect(screen.getByRole('button', { name: 'Confirm' })).toHaveProperty('disabled', true)
  })
})
