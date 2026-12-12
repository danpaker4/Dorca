import {
  MAIN_RELEASE_REPO,
  WINDOWS_ARM64_UPDATE_CHANNEL
} from '../../shared/updater/release-channel'
import { isWindowsArm64 } from '../windows-arm64'

type GenericUpdateFeedOptions = {
  provider: 'generic'
  url: string
  channel?: string
  useMultipleRangeRequest: false
}

/** Dorca publishes latest.yml for Windows x64 and uses a separate manifest for native ARM64. */
export function getGenericUpdateFeedOptions(
  url: string,
  {
    platform = process.platform,
    arch = process.arch
  }: { platform?: NodeJS.Platform; arch?: string } = {}
): GenericUpdateFeedOptions {
  return {
    provider: 'generic',
    url,
    // GitHub's release CDN rejects multipart ranges with 501, forcing a full download instead of a differential one.
    useMultipleRangeRequest: false,
    ...(isWindowsArm64(platform, arch) && { channel: WINDOWS_ARM64_UPDATE_CHANNEL })
  }
}

export function getLatestReleaseFeedOptions(): GenericUpdateFeedOptions {
  return getGenericUpdateFeedOptions(
    `https://github.com/${MAIN_RELEASE_REPO}/releases/latest/download`
  )
}
