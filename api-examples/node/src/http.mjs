function fail(status, message) {
  throw Object.assign(new Error(message), { status, code: status })
}

export async function readJson(request, limit = 8192) {
  if (
    !String(request.headers['content-type'] || '')
      .split(';')[0]
      .trim()
      .toLowerCase()
      .match(/^application\/json$/)
  ) {
    fail(415, '请使用 application/json')
  }
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > limit) fail(413, '请求体过大')
    chunks.push(chunk)
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error()
    return value
  } catch {
    fail(400, 'JSON 格式错误')
  }
}
