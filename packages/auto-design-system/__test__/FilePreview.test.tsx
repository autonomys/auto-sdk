import type { EncryptionAlgorithm, OffchainFileMetadata } from '@autonomys/auto-dag-data'
import type { NetworkId } from '@autonomys/auto-utils/constants'
import { fireEvent, render, screen } from '@testing-library/react'
import React from 'react'
import { FilePreview, FilePreviewProps } from '../src/components/common/FilePreview'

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

const renderPreview = (props: Partial<FilePreviewProps> & Pick<FilePreviewProps, 'metadata'>) =>
  render(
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
    />,
  )

describe('FilePreview text files', () => {
  it.each([
    ['snippet.ts', 'text/plain', 'if (a < b && c) <div>x</div>\n'],
    ['page.html', 'text/html', '<img src=x onerror="alert(1)"><script>alert(2)</script>'],
    ['notes.md', 'text/markdown', 'Fish &amp; chips &lt;3'],
  ])('shows the contents of %s exactly as written', (name, mimeType, textContent) => {
    const { container } = renderPreview({
      metadata: fileMetadata(name, mimeType),
      gatewayUrl: 'https://gateway.example/file',
      textContent,
    })

    const code = container.querySelector('pre code')
    expect(code?.textContent).toBe(textContent)
    expect(code?.children).toHaveLength(0)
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

describe('FilePreview password prompt', () => {
  const encryptedMetadata = fileMetadata('secret.txt', 'text/plain', {
    uploadOptions: { encryption: { algorithm: 'AES_256_GCM' as EncryptionAlgorithm } },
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
})
