const {test} = require('node:test')
const assert = require('node:assert/strict')
const releaseCache = require('../release-cache')
const {cachedRelease, downloadInfo, refreshRelease, fromGitHub} = require('../src/releases')

function release(version = 'v2.2.0') {
  return {
    tag_name: version,
    published_at: '2026-01-01T00:00:00Z',
    assets: ['windows-amd64', 'linux-arm64', 'darwin-arm64'].map(platform => {
      const name = 'cryptopower-' + platform + '-' + version + '.zip'
      return {name, state: 'uploaded', download_count: 12,
        browser_download_url: 'https://github.com/crypto-power/cryptopower/releases/download/' + version + '/' + name}
    }),
  }
}

test('first visit and corrupt storage still expose published packages', () => {
  global.window = {localStorage: {getItem: () => '{'}}
  const info = downloadInfo(cachedRelease())
  for (const key of ['macAmdUrl','macArmUrl','windows64Url','windows32Url','linuxAmdUrl','linuxArmUrl','androidApkUrl']) {
    assert.match(info[key], /^https:\/\/github\.com\/crypto-power\/cryptopower\/releases\/download\/v2\.1\.1\//)
  }
  assert.equal(info.totalDownloads, null)
})

test('a successful response survives reload, failures, and incomplete refreshes', async () => {
  let stored
  global.window = {localStorage: {getItem: () => stored, setItem: (_, value) => {stored = value}}}
  const fresh = fromGitHub(release())
  global.fetch = async () => ({ok: true, json: async () => fresh})
  await refreshRelease()
  assert.deepEqual(cachedRelease(), fresh)
  assert.equal(fresh.totalDownloads,36)
  const previous = stored
  for (const response of [{ok:false,status:429},{ok:true,json:async()=>({})}, {ok:true,json:async()=>({...fresh,files:[]})}]) {
    global.fetch = async () => response
    await assert.rejects(refreshRelease())
    assert.equal(stored,previous)
  }
  global.fetch = async () => ({ok:true,json: async()=>({...fresh,files:fresh.files.slice(1)})})
  await refreshRelease()
  assert.equal(stored,previous)
  global.fetch = async () => ({ok:true,json: async()=>({...fresh,totalDownloads:42})})
  await refreshRelease()
  assert.equal(cachedRelease().totalDownloads,42)
})

test('third-party download URLs cannot replace GitHub links', () => {
  const data = release()
  data.assets[0].browser_download_url = 'https://example.org/wallet.zip'
  assert.throws(() => fromGitHub(data))
})

test('concurrent visitors share a request, with stale data served on failure', async () => {
  let calls = 0, now = 0
  const handler = releaseCache(async () => {
    calls++
    if (calls === 2) throw new Error('429')
    return release()
  }, () => now)
  const read = () => handler({}, {json: value => value})
  const [first, second] = await Promise.all([read(),read()])
  assert.deepEqual(first,second)
  assert.equal(calls,1)
  now += 601000
  assert.deepEqual(await read(),first)
  assert.deepEqual(await read(),first)
  assert.equal(calls,2)
})
