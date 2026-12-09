// Auto Drive writes every CID with `cidToString` from auto-dag-data, which is
// CIDv1 in lowercase base32: a `b` prefix and then only `a-z` and `2-7`.
const CID_PATTERN = /^b[a-z2-7]+$/

/**
 * Checks a CID and returns it ready to put in a URL path.
 *
 * The calls build their URLs as `/objects/${cid}/...`, so a value with `/`,
 * `?`, `#` or `..` would change the route the request goes to, still with
 * the caller's API key. This throws for anything that is not a CID in the
 * format Auto Drive uses, so that value never reaches `fetch`. The server
 * looks CIDs up as exact strings, so a CID in another format (CIDv0,
 * uppercase, base58) cannot match an object anyway.
 *
 * `CID.parse` from multiformats is not used because that package is ESM
 * only: this package compiles to CommonJS and cannot import it statically.
 *
 * @param {string} cid - The CID to check.
 * @returns {string} - The CID encoded with `encodeURIComponent`.
 * @throws {Error} - Throws if the value is not a CID in the format Auto Drive uses.
 */
export const cidPathSegment = (cid: string): string => {
  if (typeof cid !== 'string' || !CID_PATTERN.test(cid)) {
    throw new Error(`Invalid CID: ${JSON.stringify(cid)}`)
  }

  return encodeURIComponent(cid)
}
