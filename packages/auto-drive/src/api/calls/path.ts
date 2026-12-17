// Auto Drive writes every CID with `cidToString` from auto-dag-data, which is
// CIDv1 in lowercase base32: a `b` prefix and then only `a-z` and `2-7`.
// auto-dag-data creates every CID with `cidFromBlakeHash` (CIDv1, raw codec,
// 32-byte blake3 hash), which is 36 bytes, so 58 base32 characters after the `b`.
const CID_PATTERN = /^b[a-z2-7]{58}$/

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

/**
 * Returns an id that the server issued ready to put in a URL path.
 *
 * Upload, download and payment intent ids, and the id of a public link, are
 * UUIDs or hex strings, so they are not checked against a format: they are
 * encoded, so `/`, `?` and `#` stay inside their own segment. Only `.`, `..`
 * and an empty id are rejected, because `encodeURIComponent` leaves them as
 * they are and `fetch` would read them as a move to another route.
 *
 * @param {string} id - The id to put in the path.
 * @returns {string} - The id encoded with `encodeURIComponent`.
 * @throws {Error} - Throws if the id is empty, `.` or `..`.
 */
export const idPathSegment = (id: string): string => {
  if (typeof id !== 'string' || id === '' || id === '.' || id === '..') {
    throw new Error(`Invalid id: ${JSON.stringify(id)}`)
  }

  return encodeURIComponent(id)
}
