import {
  assignmentRoutes,
  type AssignmentErrorBody,
  type AssignmentRequest,
  type AssignmentResponse,
  type AssignmentRoute,
} from "@razzoozle/common/validators/assignment"

export class AssignmentApiError extends Error {
  readonly status: number
  readonly body: AssignmentErrorBody

  constructor(status: number, body: AssignmentErrorBody) {
    super(body.error)
    this.name = "AssignmentApiError"
    this.status = status
    this.body = body
  }
}

/** Shared transport for the two assignment clients. Each supplies its own authentication. */
export async function requestAssignment<R extends AssignmentRoute>(
  name: R,
  send: (path: string, options: RequestInit) => Promise<Response>,
  body: AssignmentRequest<R>,
  pathValues: { id?: string; quizzId?: string } = {},
): Promise<AssignmentResponse<R>> {
  const route = assignmentRoutes[name]
  const path = pathValues.id === undefined
    ? route.path
    : route.path.replace(":id", encodeURIComponent(pathValues.id))
  const query = pathValues.quizzId === undefined
    ? ""
    : `?${new URLSearchParams({ quizzId: pathValues.quizzId })}`
  const response = await send(path + query, {
    method: route.method,
    cache: "no-store",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })

  if (response.status === route.status) {
    const value: unknown = response.status === 204 ? undefined : await response.json()
    return route.response.parse(value) as AssignmentResponse<R>
  }

  const errors = route.errors.filter((error) => error.status === response.status)
  if (errors.length) {
    const body: unknown = await response.json()
    for (const error of errors) {
      const parsed = error.body.safeParse(body)
      if (parsed.success) throw new AssignmentApiError(response.status, parsed.data)
    }
  }

  throw new Error(`Unexpected assignment response (${response.status})`)
}

const childFetch = (token?: string) => (path: string, options: RequestInit) => {
  const headers = new Headers(options.headers)
  if (token) headers.set("Authorization", `Bearer ${token}`)
  return fetch(path, { ...options, headers, credentials: "omit" })
}

export const assignmentApi = {
  get: (id: string) => requestAssignment("get", childFetch(), undefined, { id }),
  login: (id: string, body: AssignmentRequest<"login">) =>
    requestAssignment("login", childFetch(), body, { id }),
  session: (id: string, token: string) =>
    requestAssignment("session", childFetch(token), undefined, { id }),
  attempt: (id: string, token: string) =>
    requestAssignment("attempt", childFetch(token), {}, { id }),
  answer: (id: string, token: string, body: AssignmentRequest<"answer">) =>
    requestAssignment("answer", childFetch(token), body, { id }),
  submit: (id: string, token: string, body: AssignmentRequest<"submit">) =>
    requestAssignment("submit", childFetch(token), body, { id }),
  logout: (id: string, token?: string) =>
    requestAssignment("logout", childFetch(token), {}, { id }),
}
