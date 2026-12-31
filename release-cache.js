const https = require('https')
const {apiUrl, fromGitHub, canReplace} = require('./src/releases')

function requestRelease() {
  return new Promise((resolve, reject) => {
    const request = https.get(apiUrl, {headers: {'User-Agent': 'Dreacot-Wallet-Website'}}, response => {
      if (response.statusCode !== 200) {
        response.resume()
        reject(new Error('GitHub returned ' + response.statusCode))
        return
      }
      let body = ''
      response.setEncoding('utf8')
      response.on('data', chunk => { body += chunk })
      response.on('error', reject)
      response.on('end', () => {
        try { resolve(JSON.parse(body)) } catch (error) { reject(error) }
      })
    })
    request.on('error', reject)
    request.setTimeout(8000, () => request.destroy(new Error('GitHub timed out')))
  })
}

// Share one refresh across visitors. Expiry triggers a retry, never eviction.
module.exports = function releaseCache(load = requestRelease, now = Date.now) {
  let latest, pending, retryAt = 0
  return async function downloads(req, res) {
    if (!pending && now() >= retryAt) {
      pending = load().then(fromGitHub).then(release => {
        if (!latest || canReplace(latest, release)) latest = release
        retryAt = now() + 10 * 60 * 1000
      }).catch(error => {
        console.warn('Release refresh failed:', error.message)
        retryAt = now() + 60 * 1000
      }).finally(() => { pending = null })
    }
    if (pending) await pending
    if (!latest) return res.status(503).end()
    return res.json(latest)
  }
}
