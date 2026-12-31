const apiUrl = 'https://api.github.com/repos/crypto-power/cryptopower/releases/latest'
const downloadRoot = 'https://github.com/crypto-power/cryptopower/releases/download/'
const cacheKey = 'dreacot.downloads.v1'
const platforms = {
  'darwin-amd64': 'macAmdUrl',
  'darwin-arm64': 'macArmUrl',
  'linux-amd64': 'linuxAmdUrl',
  'linux-arm64': 'linuxArmUrl',
  'windows-amd64': 'windows64Url',
  'windows-386': 'windows32Url',
  'freebsd-amd64': 'freebsdAmdUrl',
  'freebsd-386': 'freebsd32Url',
}

// Verified against the published v2.1.1 assets. Keep first visits usable offline.
const fallback = {
  version: 'v2.1.1',
  releasedAt: '2025-08-20T16:11:19Z',
  totalDownloads: null,
  files: [
    'cryptopower-darwin-amd64-v2.1.1.zip',
    'cryptopower-darwin-arm64-v2.1.1.zip',
    'cryptopower-linux-amd64-v2.1.1.zip',
    'cryptopower-linux-arm64-v2.1.1.zip',
    'cryptopower-windows-amd64-v2.1.1.zip',
    'cryptopower-windows-386-v2.1.1.zip',
    'cryptopower-v2.1.1.apk',
  ],
}

function validate(release) {
  const { version, releasedAt, totalDownloads, files } = release
  if (typeof version !== 'string' || !/^v?\d[\w.+-]*$/.test(version) ||
      typeof releasedAt !== 'string' || !Number.isFinite(Date.parse(releasedAt)) ||
      !Number.isSafeInteger(totalDownloads) || totalDownloads < 0 ||
      !Array.isArray(files) || !files.length || files.some(name =>
        typeof name !== 'string' || !/^[\w-][\w.+-]*$/.test(name))) {
    throw new Error('Invalid release')
  }
  if (!Object.keys(platforms).some(platform =>
    files.some(name => name.startsWith('cryptopower-' + platform + '-')))) {
    throw new Error('No desktop downloads')
  }
  return { version, releasedAt, totalDownloads, files }
}

function fromGitHub(data) {
  if (data.draft || data.prerelease || !Array.isArray(data.assets)) throw new Error('Incomplete release')
  let totalDownloads = 0
  const files = []
  for (const asset of data.assets) {
    if (asset.state !== 'uploaded' || !Number.isSafeInteger(asset.download_count) ||
        asset.download_count < 0 || asset.browser_download_url !== downloadRoot + data.tag_name + '/' + asset.name) {
      throw new Error('Incomplete release asset')
    }
    totalDownloads += asset.download_count
    if (!/\.(asc|sig|sha256|txt)$/i.test(asset.name)) files.push(asset.name)
  }
  return validate({version:data.tag_name, releasedAt:data.published_at, totalDownloads, files})
}

function downloadInfo({version, releasedAt, totalDownloads, files}) {
  const result = { version, releasedAt, totalDownloads }
  const url = name => name ? downloadRoot + version + '/' + name : null
  for (const [platform, key] of Object.entries(platforms)) {
    result[key] = url(files.find(name => name.startsWith('cryptopower-' + platform + '-')))
  }
  result.androidApkUrl = url(files.find(name => name.endsWith('.apk')))
  return result
}

function canReplace(previous, next) {
  if (Date.parse(next.releasedAt) < Date.parse(previous.releasedAt)) return false
  if (next.version !== previous.version) return true
  // A partially published response must not remove existing builds of the same version.
  const before = downloadInfo(previous)
  const after = downloadInfo(next)
  return Object.keys(before).every(key => !key.endsWith('Url') || !before[key] || after[key])
}

function cachedRelease() {
  try {
    const saved = validate(JSON.parse(window.localStorage.getItem(cacheKey)))
    if (canReplace(fallback, saved)) return saved
  } catch (_) { /* New visitor, corrupt cache or blocked storage. */ }
  return fallback
}

async function refreshRelease() {
  const direct = process.env.NODE_ENV === 'development'
  const response = await fetch(direct ? apiUrl : '/api/downloads')
  if (!response.ok) throw new Error('Release request failed: ' + response.status)
  const data = await response.json()
  const fresh = direct ? fromGitHub(data) : validate(data)
  const previous = cachedRelease()
  if (!canReplace(previous, fresh)) return previous
  try {
    window.localStorage.setItem(cacheKey, JSON.stringify(fresh))
  } catch (_) { /* Keep the valid response in memory when storage is unavailable. */ }
  return fresh
}

module.exports = { canReplace, apiUrl, fromGitHub, downloadInfo, cachedRelease, refreshRelease }
