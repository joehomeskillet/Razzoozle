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
  const headers = new Headers()
  if (body !== undefined) headers.set("Content-Type", "application/json")
  if (name === "login" || name === "session" || name === "submit" || name === "results") {
    headers.set("X-Assignment-State", "2")
  }
  const response = await send(path + query, {
    method: route.method,
    cache: "no-store",
    headers,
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

const REQUEST_TIMEOUT_MS = 15_000
// As long as an answer in free solo: the child waits in front of the question.
const ANSWER_TIMEOUT_MS = 5_000

interface ChildOptions {
  timeout?: number
  keepalive?: boolean
}

/** Chrome 100 has no AbortSignal.timeout(). The signal also ends a reply that stops halfway. */
async function childRequest<R extends AssignmentRoute>(
  name: R,
  body: AssignmentRequest<R>,
  id: string,
  token?: string,
  { timeout = REQUEST_TIMEOUT_MS, keepalive }: ChildOptions = {},
): Promise<AssignmentResponse<R>> {
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), timeout)
  try {
    return await requestAssignment(name, (path, options) => {
      const headers = new Headers(options.headers)
      if (token) headers.set("Authorization", `Bearer ${token}`)
      return fetch(path, { ...options, headers, credentials: "omit", keepalive, signal: controller.signal })
    }, body, { id })
  } finally {
    clearTimeout(timeoutId)
  }
}

export const assignmentApi = {
  get: (id: string) => childRequest("get", undefined, id),
  login: (id: string, body: AssignmentRequest<"login">) => childRequest("login", body, id),
  session: (id: string, token: string) => childRequest("session", undefined, id, token),
  attempt: (id: string, token: string) => childRequest("attempt", {}, id, token),
  answer: (id: string, token: string, body: AssignmentRequest<"answer">) =>
    childRequest("answer", body, id, token, { timeout: ANSWER_TIMEOUT_MS }),
  submit: (id: string, token: string, body: AssignmentRequest<"submit">) => childRequest("submit", body, id, token),
  // The child may close the window right away.
  logout: (id: string, token?: string) => childRequest("logout", {}, id, token, { keepalive: true }),
}
