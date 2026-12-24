export function runManagerLogout(actions: {
  emitLogout: () => void
  clearSession: () => void
  disconnect: () => void
  goToLogin: () => void
}): void {
  actions.emitLogout()
  actions.clearSession()
  actions.disconnect()
  actions.goToLogin()
}
