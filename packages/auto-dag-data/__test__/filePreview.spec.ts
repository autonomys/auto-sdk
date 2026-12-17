import { canDisplayDirectly, needsContentParsing, OffchainFileMetadata } from '../src/index.js'

const file = (name: string, mimeType: string): OffchainFileMetadata => ({
  type: 'file',
  dataCid: 'bafkr6ie2v2ngfapexample',
  name,
  mimeType,
  totalSize: BigInt(64),
  totalChunks: 1,
  chunks: [],
})

describe('file preview helpers', () => {
  // The MIME types lookupMimeType gives these extensions
  it.each([
    ['index.ts', 'video/mp2t'],
    ['main.rs', 'application/rls-services+xml'],
    ['notes.txt', 'text/plain'],
  ])('reads %s as text rather than streaming it as media', (name, mimeType) => {
    expect(needsContentParsing(file(name, mimeType))).toBe(true)
    expect(canDisplayDirectly(file(name, mimeType))).toBe(false)
  })

  it.each([
    ['clip.mp4', 'video/mp4'],
    ['photo.png', 'image/png'],
    ['song.mp3', 'audio/mpeg'],
    ['paper.pdf', 'application/pdf'],
  ])('streams %s as media', (name, mimeType) => {
    expect(canDisplayDirectly(file(name, mimeType))).toBe(true)
    expect(needsContentParsing(file(name, mimeType))).toBe(false)
  })

  it.each([
    // A name with no dot counts as its own extension, so `Go` matches `go`
    ['Go', 'audio/mpeg'],
    ['track.go', 'audio/mpeg'],
    ['song.mp3', 'text/plain'],
    ['photo.png', 'text/plain'],
  ])('streams %s typed %s as media, though one of the two looks like text', (name, mimeType) => {
    expect(canDisplayDirectly(file(name, mimeType))).toBe(true)
  })
})
