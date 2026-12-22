import { ArgsWithoutPagination } from '../../utils/types'
import { AutoDriveApiHandler } from '../types'
import { toApiError } from './errors'
import { cidPathSegment } from './path'

/**
 * Shares an object with a specified public ID.
 *
 * This function sends a request to the server to share an object identified
 * by its CID. The object will be shared with the provided public ID, allowing
 * access to the object for users with that ID.
 *
 * @param {AutoDriveApiHandler} api - The API instance used to send requests.
 * @param {ArgsWithoutPagination<{ cid: string; publicId: string }>} query - The query parameters containing the CID of the object to share and the public ID to share it with.
 * @returns {Promise<void>} - A promise that resolves when the object has been successfully shared.
 * @throws {Error} - Throws an error if the sharing process fails.
 */
export const shareObject = async (
  api: AutoDriveApiHandler,
  query: ArgsWithoutPagination<{ cid: string; publicId: string }>,
): Promise<void> => {
  const response = await api.sendAPIRequest(
    `/objects/${cidPathSegment(query.cid)}/share`,
    {
      method: 'POST',
      headers: new Headers({
        'Content-Type': 'application/json',
      }),
    },
    JSON.stringify({ publicId: query.publicId }),
  )

  if (!response.ok) {
    throw await toApiError(response, 'Failed to share object')
  }
}

/**
 * Marks an object as deleted by sending a request to the server.
 *
 * This function sends a request to the server to mark an object identified
 * by its CID as deleted. This action is typically irreversible and should
 * be used with caution.
 *
 * @param {AutoDriveApiHandler} api - The API instance used to send requests.
 * @param {ArgsWithoutPagination<{ cid: string }>} query - The query parameters containing the CID of the object to mark as deleted.
 * @returns {Promise<void>} - A promise that resolves when the object has been marked as deleted.
 * @throws {Error} - Throws an error if the marking process fails.
 */
export const markObjectAsDeleted = async (
  api: AutoDriveApiHandler,
  query: ArgsWithoutPagination<{ cid: string }>,
): Promise<void> => {
  const response = await api.sendAPIRequest(`/objects/${cidPathSegment(query.cid)}/delete`, {
    method: 'POST',
  })

  if (!response.ok) {
    throw await toApiError(response, 'Failed to mark object as deleted')
  }
}

/**
 * Restores an object that has been marked as deleted by sending a request to the server.
 *
 * This function sends a request to the server to restore an object identified
 * by its CID. The restoration process may depend on the server's implementation
 * and the object's current state.
 *
 * @param {AutoDriveApiHandler} api - The API instance used to send requests.
 * @param {ArgsWithoutPagination<{ cid: string }>} query - The query parameters containing the CID of the object to restore.
 * @returns {Promise<void>} - A promise that resolves when the object has been successfully restored.
 * @throws {Error} - Throws an error if the restoration process fails.
 */
export const restoreObject = async (
  api: AutoDriveApiHandler,
  query: ArgsWithoutPagination<{ cid: string }>,
): Promise<void> => {
  const response = await api.sendAPIRequest(`/objects/${cidPathSegment(query.cid)}/restore`, {
    method: 'POST',
  })

  if (!response.ok) {
    throw await toApiError(response, 'Failed to restore object')
  }
}

/**
 * Publishes an object by sending a request to the server.
 *
 * This function sends a request to the server to publish an object identified
 * by its CID. The publication process may depend on the server's implementation
 * and the object's current state.
 *
 * @param {AutoDriveApiHandler} api - The API instance used to send requests.
 * @param {ArgsWithoutPagination<{ cid: string }>} query - The query parameters containing the CID of the object to publish.
 * @returns {Promise<void>} - A promise that resolves when the object has been successfully published.
 * @throws {Error} - Throws an error if the publication process fails.
 */
export const publishObject = async (
  api: AutoDriveApiHandler,
  query: ArgsWithoutPagination<{ cid: string }>,
): Promise<{ result: string }> => {
  const response = await api.sendAPIRequest(`/objects/${cidPathSegment(query.cid)}/publish`, {
    method: 'POST',
  })

  if (!response.ok) {
    throw await toApiError(response, 'Failed to publish object')
  }

  return response.json()
}

/**
 * Unpublishes an object by sending a request to the server.
 *
 * This function asks the server to remove the caller's public download links
 * of the object identified by its CID, so they stop working. It is the reverse
 * of `publishObject`. The object itself is not deleted.
 *
 * The server removes only the links created by the caller. Links that other
 * users created for the same CID keep working. It answers 204 with an empty
 * body, also when the caller has no link for the object, so calling it twice
 * is safe.
 *
 * @param {AutoDriveApiHandler} api - The API instance used to send requests.
 * @param {ArgsWithoutPagination<{ cid: string }>} query - The query parameters containing the CID of the object to unpublish.
 * @returns {Promise<void>} - A promise that resolves when the object has been successfully unpublished.
 * @throws {Error} - Throws an error with the server's message if the request fails.
 */
export const unpublishObject = async (
  api: AutoDriveApiHandler,
  query: ArgsWithoutPagination<{ cid: string }>,
): Promise<void> => {
  const response = await api.sendAPIRequest(`/objects/${cidPathSegment(query.cid)}/unpublish`, {
    method: 'POST',
  })

  if (!response.ok) {
    throw await toApiError(response, 'Failed to unpublish object')
  }
}

/**
 * Reports an object by sending a request to the server.
 *
 * This function sends a request to the server to report an object identified
 * by its CID. The report will be reviewed by moderators.
 *
 * @param {AutoDriveApiHandler} api - The API instance used to send requests.
 * @param {ArgsWithoutPagination<{ cid: string }>} query - The query parameters containing the CID of the object to report.
 * @returns {Promise<void>} - A promise that resolves when the object has been successfully reported.
 * @throws {Error} - Throws an error if the reporting process fails.
 */
export const reportObject = async (
  api: AutoDriveApiHandler,
  query: ArgsWithoutPagination<{ cid: string }>,
): Promise<void> => {
  const response = await api.sendAPIRequest(`/objects/${cidPathSegment(query.cid)}/report`, {
    method: 'POST',
  })

  if (!response.ok) {
    throw await toApiError(response, 'Failed to report object')
  }
}

/**
 * Bans an object by sending a request to the server.
 *
 * This function sends a request to the server to ban an object identified
 * by its CID. Only authorized users can ban objects.
 *
 * @param {AutoDriveApiHandler} api - The API instance used to send requests.
 * @param {ArgsWithoutPagination<{ cid: string }>} query - The query parameters containing the CID of the object to ban.
 * @returns {Promise<void>} - A promise that resolves when the object has been successfully banned.
 * @throws {Error} - Throws an error if the banning process fails.
 */
export const banObject = async (
  api: AutoDriveApiHandler,
  query: ArgsWithoutPagination<{ cid: string }>,
): Promise<void> => {
  const response = await api.sendAPIRequest(`/objects/${cidPathSegment(query.cid)}/ban`, {
    method: 'POST',
  })

  if (!response.ok) {
    throw await toApiError(response, 'Failed to ban object')
  }
}

/**
 * Dismisses a report on an object by sending a request to the server.
 *
 * This function sends a request to the server to dismiss a report on an object
 * identified by its CID. Only authorized users can dismiss reports.
 *
 * @param {AutoDriveApiHandler} api - The API instance used to send requests.
 * @param {ArgsWithoutPagination<{ cid: string }>} query - The query parameters containing the CID of the object whose report should be dismissed.
 * @returns {Promise<void>} - A promise that resolves when the report has been successfully dismissed.
 * @throws {Error} - Throws an error if the dismissal process fails.
 */
export const dismissReport = async (
  api: AutoDriveApiHandler,
  query: ArgsWithoutPagination<{ cid: string }>,
): Promise<void> => {
  const response = await api.sendAPIRequest(
    `/objects/${cidPathSegment(query.cid)}/dismiss-report`,
    {
      method: 'POST',
    },
  )

  if (!response.ok) {
    throw await toApiError(response, 'Failed to dismiss report')
  }
}
