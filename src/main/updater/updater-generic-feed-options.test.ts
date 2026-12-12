import { EventEmitter } from 'node:events'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getGenericUpdateFeedOptions } from './updater-generic-feed-options'
import {
  isGitHubReleaseTransitionFailure,
  isMissingUpdateManifestFailure
} from './releases/updater-fallback'

const { netRequestMock } = vi.hoisted(() => ({
  netRequestMock: vi.fn()
}))

vi.mock('electron', () => ({ net: { fetch: vi.fn(), request: netRequestMock } }))

const FEED_URL = 'https://github.com/danpaker4/Dorca/releases/download/v2.0.23'

describe('Dorca Windows update feed and readiness', () => {
  beforeEach(() => {
    netRequestMock.mockReset()
  })

  it('uses the default channel for Windows x64 and the architecture-specific channel for ARM64', () => {
    expect(getGenericUpdateFeedOptions(FEED_URL, { platform: 'win32', arch: 'x64' })).toEqual({
      provider: 'generic',
      url: FEED_URL,
      useMultipleRangeRequest: false
    })
    expect(getGenericUpdateFeedOptions(FEED_URL, { platform: 'win32', arch: 'arm64' })).toEqual({
      provider: 'generic',
      url: FEED_URL,
      useMultipleRangeRequest: false,
      channel: 'latest-arm64'
    })
    expect(getGenericUpdateFeedOptions(FEED_URL, { platform: 'darwin', arch: 'arm64' })).toEqual({
      provider: 'generic',
      url: FEED_URL,
      useMultipleRangeRequest: false
    })
    expect(getGenericUpdateFeedOptions(FEED_URL, { platform: 'linux', arch: 'x64' })).toEqual({
      provider: 'generic',
      url: FEED_URL,
      useMultipleRangeRequest: false
    })
  })

  it('classifies missing stable*.yml errors identically to latest*.yml errors', () => {
    for (const manifest of ['stable.yml', 'stable-arm64.yml', 'latest.yml', 'latest-arm64.yml']) {
      expect(isGitHubReleaseTransitionFailure(`http error 404 for ${manifest}`)).toBe(true)
      expect(isMissingUpdateManifestFailure(`HttpError: 404 Not Found ${manifest}`)).toBe(true)
    }
  })

  it('probes latest.yml and latest-arm64.yml for remote Windows hosts', async () => {
    const probedUrls: string[] = []
    netRequestMock.mockImplementation(({ url }: { url: string }) => {
      probedUrls.push(url)
      const request = Object.assign(new EventEmitter(), {
        abort: () => {},
        end: () => {
          queueMicrotask(() => {
            if (url.endsWith('/latest.yml')) {
              request.emit('redirect', 302, 'GET', 'https://objects.githubusercontent.com/asset')
            } else {
              request.emit('response', { statusCode: 404 })
            }
          })
        }
      })
      return request
    })

    const { probeRemoteServerTagReadiness } = await import('./releases/updater-release-readiness')
    await expect(
      probeRemoteServerTagReadiness('v2.0.23', { hostPlatform: 'win32' })
    ).resolves.toEqual({ readiness: 'ready', daemonProtocolVersion: null })
    expect(probedUrls.sort()).toEqual([
      'https://github.com/danpaker4/Dorca/releases/download/v2.0.23/latest-arm64.yml',
      'https://github.com/danpaker4/Dorca/releases/download/v2.0.23/latest.yml'
    ])
  })
})
