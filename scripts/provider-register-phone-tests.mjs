// API tests: provider register with phone + forgot-password + profile phone update
// Run against local dev server (sqlite) on :3000
const BASE = 'http://localhost:3000'
let pass = 0, fail = 0
function check(name, cond, extra = '') {
  if (cond) { pass++; console.log('  PASS:', name, extra ? `(${extra})` : '') }
  else { fail++; console.log('  FAIL:', name, extra ? `(${extra})` : '') }
}

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const PDF = Buffer.from(`%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj
trailer<</Size 4/Root 1 0 R>>
%%EOF`, 'utf8')

async function api(path, { method = 'POST', json, form, cookie } = {}) {
  const headers = {}
  if (json) headers['Content-Type'] = 'application/json'
  if (cookie) headers['Cookie'] = cookie
  const res = await fetch(BASE + path, {
    method,
    headers,
    body: json ? JSON.stringify(json) : form,
  })
  const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : []
  const authCookie = (setCookies.find(c => c.startsWith('provider-token')) || '').split(';')[0]
  let data = null
  try { data = await res.json() } catch { /* ignore */ }
  return { status: res.status, data, cookie: authCookie }
}

function providerForm({ firstName = 'تست', lastName = 'ارائه‌دهنده', nationalId, phone, username, password = 'Test1234', serviceType = 'MASSAGE' }) {
  const fd = new FormData()
  fd.append('firstName', firstName)
  fd.append('lastName', lastName)
  fd.append('nationalId', nationalId)
  if (phone !== undefined) fd.append('phone', phone)
  fd.append('username', username)
  fd.append('password', password)
  fd.append('serviceType', serviceType)
  fd.append('province', 'تهران')
  fd.append('city', 'تهران')
  fd.append('servedNeighborhoods', JSON.stringify(['ونک']))
  fd.append('profilePhoto', new Blob([PNG], { type: 'image/png' }), 'photo.png')
  fd.append('doc_MASSAGE_CERT', new Blob([PDF], { type: 'application/pdf' }), 'cert.pdf')
  return fd
}

async function main() {
  // 1) register WITHOUT phone → must fail
  let r = await api('/api/provider/register', { form: providerForm({ nationalId: '9123456787', phone: undefined, username: 'nopphone1' }) })
  check('register without phone rejected', r.status === 400 && (r.data?.error || '').includes('موبایل'), `status=${r.status} err=${r.data?.error}`)

  // 2) register with INVALID phone → must fail
  r = await api('/api/provider/register', { form: providerForm({ nationalId: '9123456787', phone: '12345', username: 'badphone1' }) })
  check('register with invalid phone rejected', r.status === 400, `status=${r.status} err=${r.data?.error}`)

  // 3) register prov1 WITH phone → must succeed and echo phone
  r = await api('/api/provider/register', { form: providerForm({ nationalId: '9123456787', phone: '09123400001', username: 'testprov1' }) })
  check('register prov1 with phone succeeds', r.status === 200 && r.data?.provider?.phone === '09123400001', `status=${r.status} phone=${r.data?.provider?.phone}`)

  // 4) duplicate phone → must fail
  r = await api('/api/provider/register', { form: providerForm({ nationalId: '4560912386', phone: '09123400001', username: 'testdup' }) })
  check('duplicate phone rejected', r.status === 400 && (r.data?.error || '').includes('موبایل'), `status=${r.status} err=${r.data?.error}`)

  // 5) login prov1
  r = await api('/api/provider/login', { json: { username: 'testprov1', password: 'Test1234' } })
  check('prov1 login with original password', r.status === 200 && r.data?.ok === true, `status=${r.status}`)

  // 6) forgot-password with phone+nationalId → temp password
  r = await api('/api/provider/forgot-password', { json: { phone: '09123400001', nationalId: '9123456787' } })
  const temp = r.data?.devTempPassword
  check('forgot-password returns devTempPassword', r.status === 200 && r.data?.ok === true && /^\d{6}$/.test(temp || ''), `status=${r.status} temp=${temp ? 'yes' : 'no'}`)

  // 7) login with temp password → mustChangePassword true
  r = await api('/api/provider/login', { json: { username: 'testprov1', password: temp } })
  check('login with temp password + mustChangePassword', r.status === 200 && r.data?.provider?.mustChangePassword === true, `status=${r.status}`)
  const provCookie = r.cookie

  // 8) change password
  r = await api('/api/provider/change-password', { json: { currentPassword: temp, newPassword: 'NewPass456', confirmPassword: 'NewPass456' }, cookie: provCookie })
  check('change-password with temp password', r.status === 200 && r.data?.ok === true, `status=${r.status} err=${r.data?.error}`)

  // 9) old temp password no longer works (one-time)
  r = await api('/api/provider/login', { json: { username: 'testprov1', password: temp } })
  check('temp password rejected after change', r.status !== 200, `status=${r.status}`)

  // 10) login with new password
  r = await api('/api/provider/login', { json: { username: 'testprov1', password: 'NewPass456' } })
  check('login with new password', r.status === 200 && !r.data?.provider?.mustChangePassword, `status=${r.status}`)
  const prov1Cookie = r.cookie

  // 11) register prov2 (for profile phone-duplicate test)
  r = await api('/api/provider/register', { form: providerForm({ nationalId: '7890345127', phone: '09123400003', username: 'testprov2' }) })
  check('register prov2 with phone', r.status === 200, `status=${r.status} err=${r.data?.error}`)

  // 12) profile PUT to another provider's phone → blocked
  r = await api('/api/provider/profile', { method: 'PUT', json: { phone: '09123400003' }, cookie: prov1Cookie })
  check('profile phone duplicate rejected', r.status === 400, `status=${r.status} err=${r.data?.error}`)

  // 13) profile PUT invalid phone → rejected
  r = await api('/api/provider/profile', { method: 'PUT', json: { phone: '123' }, cookie: prov1Cookie })
  check('profile invalid phone rejected', r.status === 400, `status=${r.status}`)

  // 14) profile PUT valid new phone → ok, then forgot works with new phone
  r = await api('/api/provider/profile', { method: 'PUT', json: { phone: '09123400002' }, cookie: prov1Cookie })
  check('profile phone update succeeds', r.status === 200 && r.data?.provider?.phone === '09123400002', `status=${r.status} phone=${r.data?.provider?.phone}`)

  // 15) forgot-password with the NEW phone works
  r = await api('/api/provider/forgot-password', { json: { phone: '09123400002', nationalId: '9123456787' } })
  check('forgot-password works with updated phone', r.status === 200 && r.data?.ok === true && /^\d{6}$/.test(r.data?.devTempPassword || ''), `status=${r.status}`)

  console.log(`\n=== RESULT: ${pass} passed, ${fail} failed ===`)
  process.exit(fail > 0 ? 1 : 0)
}

main().catch(e => { console.error('TEST CRASH:', e); process.exit(1) })
