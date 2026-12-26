import type { AssignmentRequest } from "@razzoozle/common/validators/assignment"
import { requestAssignment } from "@razzoozle/web/features/game/api/assignment"
import { fetchWithAuth } from "@razzoozle/web/lib/api"

export const managerAssignmentsApi = {
  create: (body: AssignmentRequest<"create">) =>
    requestAssignment("create", fetchWithAuth, body),
  list: (quizzId?: string) => requestAssignment("list", fetchWithAuth, undefined, { quizzId }),
  results: (id: string) => requestAssignment("results", fetchWithAuth, undefined, { id }),
  patch: (id: string, body: AssignmentRequest<"patch">) =>
    requestAssignment("patch", fetchWithAuth, body, { id }),
  delete: (id: string) => requestAssignment("delete", fetchWithAuth, undefined, { id }),
  unlock: (id: string, body: AssignmentRequest<"unlock">) =>
    requestAssignment("unlock", fetchWithAuth, body, { id }),
}
