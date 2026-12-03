import { describe, it, expect } from 'vitest'
import { extractDriveFileId, resolveMediaPreviewUrl, sanitizeSafeMediaUrl, toDriveViewUrl } from '../../utils/mediaUrls'

describe('mediaUrls utility', () => {
  it('extracts Drive file IDs from supported Google Drive and proxy URL formats', () => {
    expect(extractDriveFileId('https://drive.google.com/file/d/file_123-ABC/view?usp=sharing')).toBe('file_123-ABC')
    expect(extractDriveFileId('https://drive.google.com/file/d/file_123-ABC')).toBe('file_123-ABC')
    expect(extractDriveFileId('https://drive.google.com/open?id=openFile99')).toBe('openFile99')
    expect(extractDriveFileId('https://drive.google.com/uc?export=view&id=ucFile77')).toBe('ucFile77')
    expect(extractDriveFileId('/api/media/drive/proxyFile55')).toBe('proxyFile55')
  })

  it('returns null for external URLs, param collisions, and malformed strings', () => {
    expect(extractDriveFileId('')).toBeNull()
    expect(extractDriveFileId('https://example.com/chart.png')).toBeNull()
    expect(extractDriveFileId('https://docs.google.com/spreadsheets/d/sheet-1/edit')).toBeNull()
    expect(extractDriveFileId('drive.google.com/open?foo=1&bid=999')).toBeNull()
  })

  it('resolves recognized Drive URLs to proxy paths while blocking unsafe schemes', () => {
    expect(resolveMediaPreviewUrl('https://drive.google.com/file/d/abc-123/view')).toBe('/api/media/drive/abc-123')
    expect(resolveMediaPreviewUrl('https://drive.google.com/open?id=xyz_789')).toBe('/api/media/drive/xyz_789')
    expect(resolveMediaPreviewUrl('https://drive.google.com/uc?id=uc_456&export=download')).toBe('/api/media/drive/uc_456')
    expect(resolveMediaPreviewUrl('https://cdn.example.com/charts/btc.png')).toBe('https://cdn.example.com/charts/btc.png')
    expect(resolveMediaPreviewUrl('javascript:alert(1)')).toBe('')
    expect(sanitizeSafeMediaUrl('javascript:alert(1)')).toBeNull()
    expect(sanitizeSafeMediaUrl('https://cdn.example.com/chart.png')).toBe('https://cdn.example.com/chart.png')
    expect(toDriveViewUrl('abc-123')).toBe('https://drive.google.com/file/d/abc-123/view')
  })
})
