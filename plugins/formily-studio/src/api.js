import { parse as parseYaml } from 'yaml'

const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options']
const MAX_DOCUMENT_BYTES = 5_000_000
const MAX_ENDPOINTS = 200
const MAX_FIELDS = 40

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function resolveUrl(value, base) {
  try {
    return new URL(value, base).toString()
  } catch (error) {
    void error
    return value
  }
}

function resolveRef(document, value, depth = 0) {
  if (!isObject(value) || typeof value.$ref !== 'string') return value
  if (depth > 8) return {}
  const target = value.$ref.replace(/^#\//, '').split('/').reduce((current, key) => current?.[key], document)
  return resolveRef(document, target ?? {}, depth + 1)
}

function collectFields(document, schema, depth = 0) {
  const resolved = resolveRef(document, schema)
  if (!isObject(resolved) || depth > 6) return []
  const properties = isObject(resolved.properties)
    ? resolved.properties
    : isObject(resolveRef(document, resolved.items)?.properties)
      ? resolveRef(document, resolved.items).properties
      : undefined
  if (!isObject(properties)) return []
  const required = new Set(Array.isArray(resolved.required) ? resolved.required : [])
  return Object.entries(properties).slice(0, MAX_FIELDS).map(([name, value]) => {
    const field = resolveRef(document, value)
    const type = typeof field?.type === 'string'
      ? field.type
      : Array.isArray(field?.type)
        ? field.type.join('|')
        : isObject(field?.items)
          ? `array<${typeof resolveRef(document, field.items)?.type === 'string' ? resolveRef(document, field.items).type : '?'}>`
          : '?'
    return {
      name,
      type,
      required: required.has(name) || (Array.isArray(field?.required) && field.required.includes(name)),
      ...(typeof field?.description === 'string' && field.description.trim() !== '' ? { description: field.description.trim() } : {}),
    }
  })
}

function summarizeEndpoint(document, pathName, method, operation) {
  const parameters = []
  const seen = new Set()
  for (const source of [document.paths?.[pathName]?.parameters, operation.parameters]) {
    if (!Array.isArray(source)) continue
    for (const raw of source) {
      const parameter = resolveRef(document, raw)
      if (!isObject(parameter) || typeof parameter.name !== 'string') continue
      const key = `${parameter.in}:${parameter.name}`
      if (seen.has(key)) continue
      seen.add(key)
      parameters.push({
        name: parameter.name,
        in: typeof parameter.in === 'string' ? parameter.in : 'query',
        required: parameter.required === true,
        type: typeof parameter.schema?.type === 'string' ? parameter.schema.type : typeof parameter.type === 'string' ? parameter.type : '?',
        ...(typeof parameter.description === 'string' && parameter.description.trim() !== '' ? { description: parameter.description.trim() } : {}),
      })
      if (parameters.length >= MAX_FIELDS) break
    }
  }
  let requestFields = []
  let responseFields = []
  if (isObject(operation.requestBody)) {
    const requestBody = resolveRef(document, operation.requestBody)
    const content = requestBody?.content?.['application/json'] ?? Object.values(requestBody?.content ?? {})[0]
    requestFields = collectFields(document, content?.schema)
  } else {
    const bodyParameter = parameters.find(parameter => parameter.in === 'body')
    if (bodyParameter !== undefined) {
      const raw = [
        ...(Array.isArray(document.paths?.[pathName]?.parameters) ? document.paths[pathName].parameters : []),
        ...(Array.isArray(operation.parameters) ? operation.parameters : []),
      ].find(parameter => isObject(parameter) && parameter.in === 'body')
      requestFields = collectFields(document, resolveRef(document, raw)?.schema)
    }
  }
  const responses = isObject(operation.responses) ? operation.responses : {}
  const responseKey = ['200', '201', '202', '204', 'default', ...Object.keys(responses)]
    .find(key => responses[key] !== undefined)
  const response = resolveRef(document, responses[responseKey])
  const responseContent = response?.content?.['application/json'] ?? Object.values(response?.content ?? {})[0]
  responseFields = collectFields(document, responseContent?.schema ?? response?.schema)
  return {
    method: method.toUpperCase(),
    path: pathName,
    ...(typeof operation.operationId === 'string' && operation.operationId.trim() !== '' ? { operationId: operation.operationId.trim() } : {}),
    summary: typeof operation.summary === 'string' ? operation.summary.trim() : typeof operation.description === 'string' ? operation.description.trim().slice(0, 300) : '',
    parameters,
    requestFields,
    responseFields,
  }
}

function baseUrlFor(document, documentUrl, override, fallback) {
  if (typeof override === 'string' && override.trim() !== '') return override.trim()
  if (Array.isArray(document.servers) && isObject(document.servers[0]) && typeof document.servers[0].url === 'string') {
    return resolveUrl(document.servers[0].url, documentUrl)
  }
  if (typeof document.host === 'string' && document.host !== '') {
    const scheme = Array.isArray(document.schemes) && typeof document.schemes[0] === 'string' ? document.schemes[0] : new URL(documentUrl).protocol.replace(':', '')
    return `${scheme}://${document.host}${typeof document.basePath === 'string' ? document.basePath : ''}`
  }
  if (typeof fallback === 'string' && fallback.trim() !== '') return fallback.trim()
  try {
    return new URL(documentUrl).origin
  } catch (error) {
    void error
    return ''
  }
}

function parseDocumentText(text, contentType) {
  const trimmed = text.trim()
  if (contentType.includes('json') || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return JSON.parse(trimmed)
    } catch (error) {
      void error
    }
  }
  try {
    return parseYaml(trimmed)
  } catch (error) {
    throw new Error(`API document is not valid JSON or YAML: ${error instanceof Error ? error.message : String(error)}`)
  }
}

function discoverSpecUrl(text, pageUrl) {
  const patterns = [
    /(?:url|spec-url|specUrl|openapiUrl)\s*[:=]\s*["']([^"']+)["']/gi,
    /["']([^"']+\.(?:json|ya?ml))["']/gi,
  ]
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const candidate = String(match[1] ?? '').trim()
      if (candidate === '' || candidate.startsWith('data:') || candidate.startsWith('blob:')) continue
      return resolveUrl(candidate, pageUrl)
    }
  }
  return null
}

async function fetchText(url, headers) {
  let parsed
  try {
    parsed = new URL(url)
  } catch (error) {
    throw new Error(`Invalid API URL: ${url}`)
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('API URL must use http or https')
  }
  const response = await fetch(url, {
    headers: {
      accept: 'application/json, application/yaml, text/yaml, text/plain, text/html, */*',
      ...(isObject(headers) ? headers : {}),
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) throw new Error(`HTTP ${response.status} fetching ${url}`)
  const text = await response.text()
  if (Buffer.byteLength(text, 'utf8') > MAX_DOCUMENT_BYTES) {
    throw new Error('API document is too large; use a smaller OpenAPI/Swagger document')
  }
  return { text, contentType: response.headers.get('content-type') ?? '', url: response.url || url }
}

/**
 * Fetch and summarize an OpenAPI/Swagger document.
 * @param url - OpenAPI JSON/YAML URL or a Swagger UI HTML page.
 * @param options - optional base URL override and request headers.
 * @returns the form API configuration and a compact endpoint summary.
 */
export async function fetchApiSummary(url, options = {}) {
  const first = await fetchText(url, options.headers)
  let documentUrl = first.url
  let text = first.text
  let contentType = first.contentType
  if (contentType.includes('html') || /^\s*</.test(text)) {
    const discovered = discoverSpecUrl(text, first.url)
    if (discovered === null) {
      throw new Error('The URL returned an HTML page without a discoverable OpenAPI/Swagger document; provide the JSON or YAML document URL instead')
    }
    const second = await fetchText(discovered, options.headers)
    documentUrl = second.url
    text = second.text
    contentType = second.contentType
  }
  const document = parseDocumentText(text, contentType)
  if (!isObject(document) || (!isObject(document.paths) && document.openapi === undefined && document.swagger === undefined)) {
    throw new Error('The URL did not return an OpenAPI/Swagger document with paths')
  }
  const baseUrl = baseUrlFor(document, documentUrl, options.baseUrl, options.fallbackBaseUrl)
  const endpoints = []
  let truncated = false
  for (const [pathName, pathItem] of Object.entries(isObject(document.paths) ? document.paths : {})) {
    if (!isObject(pathItem)) continue
    for (const method of HTTP_METHODS) {
      const operation = pathItem[method]
      if (!isObject(operation)) continue
      if (endpoints.length >= MAX_ENDPOINTS) {
        truncated = true
        break
      }
      endpoints.push(summarizeEndpoint(document, pathName, method, operation))
    }
    if (truncated) break
  }
  return {
    api: {
      documentUrl,
      baseUrl,
      ...(typeof document.info?.title === 'string' ? { title: document.info.title } : {}),
      ...(typeof document.info?.version === 'string' ? { version: document.info.version } : {}),
      ...(isObject(options.headers) ? { headers: options.headers } : {}),
      endpoints,
      ...(truncated ? { truncated: true } : {}),
    },
    endpointCount: endpoints.length,
    truncated,
  }
}
