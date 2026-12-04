const PACKAGED_COMMON_ALLOWED_PREFIXES = [
  'app.asar.unpacked/out/mobile-web/',
  'app.asar.unpacked/out/cli/',
  'node_modules/'
]

/** Validates a Resources/-relative path used by schemaVersion 5 `packagedCommonPaths`. */
/** @param {unknown} value */
export function isSafeOrcadPackagedCommonPath(value) {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.includes('\\') ||
    value.includes('\0') ||
    value.includes(':')
  ) {
    return false
  }
  if (!PACKAGED_COMMON_ALLOWED_PREFIXES.some((prefix) => value.startsWith(prefix))) {
    return false
  }
  return value
    .split('/')
    .every(
      (segment) =>
        segment !== '' &&
        segment !== '.' &&
        segment !== '..' &&
        !segment.endsWith('.') &&
        !segment.endsWith(' ')
    )
}
