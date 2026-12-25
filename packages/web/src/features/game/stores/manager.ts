import type { Player } from "@razzoozle/common/types/game"
import type { ExperienceTransition } from "@razzoozle/common/types/game/experience"
import type { RecapProgress } from "@razzoozle/common/types/game/socket"
import type { StatusDataMap } from "@razzoozle/common/types/game/status"
import type { ManagerConfig } from "@razzoozle/common/types/manager"
import {
  createStatus,
  type Status,
} from "@razzoozle/web/features/game/utils/createStatus"
import { create } from "zustand"

interface ManagerStore<T> {
  config: ManagerConfig | null

  gameId: string | null
  inviteCode: string | null
  status: Status<T> | null
  players: Player[]
  // Latest GAME.TOTAL_PLAYERS since the last roster snapshot (null = none yet).
  totalPlayers: number | null
  // True from a new connection until the server has confirmed the host on it and
  // sent the current state. Until then the screen may show an old phase.
  awaitingSync: boolean
  // Kept in-memory only (never persisted) so the satellite-display pairing UI
  // can authenticate the pairing without re-prompting.
  password: string | null

  // Experience envelope: terminalView controls which final view to render
  // (finale-wire-contract). Synced across all three display routes.
  experienceTransition: ExperienceTransition | null
  terminalView: "final_results" | "recap_leaderboard" | null
  // Winners of the finished Flower Battle. Kept here because the server sends
  // them right after the envelope that mounts the lazy garden display.
  flowerBattleWinnerTeamIds: readonly string[] | null

  // What the server tells the displays apart from the status. Both name their
  // game: a display hears them before it knows which game it is paired to.
  pausedGameId: string | null
  recapProgress: (RecapProgress & { gameId: string }) | null

  // Auth token, role, and username from login
  token: string | null
  role: "admin" | "user" | null
  username: string | null

  setConfig: (_config: ManagerConfig) => void
  patchQuizzLabels: (_quizzId: string, _labelIds: number[]) => void
  setGameId: (_gameId: string | null) => void
  setInviteCode: (_inviteCode: string | null) => void
  setStatus: <K extends keyof T>(_name: K, _data: T[K]) => void
  resetStatus: () => void
  setPlayers: (_players: Player[]) => void
  setTotalPlayers: (_total: number) => void
  setAwaitingSync: (_awaitingSync: boolean) => void
  setPassword: (_password: string) => void
  setExperienceTransition: (_transition: ExperienceTransition | null) => void
  setTerminalView: (_view: "final_results" | "recap_leaderboard" | null) => void
  setFlowerBattleWinnerTeamIds: (_teamIds: readonly string[]) => void
  setGamePaused: (_gameId: string, _paused: boolean) => void
  setRecapProgress: (_progress: RecapProgress & { gameId: string }) => void

  setToken: (_token: string) => void
  setRole: (_role: "admin" | "user") => void
  setUsername: (_username: string) => void
  logout: () => void

  reset: () => void
}

const initialState = {
  config: null,
  gameId: null,
  inviteCode: null,
  status: null,
  players: [],
  totalPlayers: null,
  awaitingSync: false,
  password: null,
  experienceTransition: null,
  terminalView: null,
  flowerBattleWinnerTeamIds: null,
  pausedGameId: null,
  recapProgress: null,
  token: null,
  role: null,
  username: null,
}

const AUTH_STORAGE_KEY = "razzoozle_auth_state"

interface StoredAuthState {
  token: string | null
  role: "admin" | "user" | null
  username: string | null
}

const loadAuthState = (): StoredAuthState => {
  try {
    if (typeof window === "undefined") {
      return { token: null, role: null, username: null }
    }
    // Per-tab storage only: the token must not survive a browser restart or
    // reach another tab.
    const stored = window.sessionStorage.getItem(AUTH_STORAGE_KEY)

    if (!stored) {
      return { token: null, role: null, username: null }
    }
    const parsed = JSON.parse(stored)
    return {
      token: parsed.token ?? null,
      role: parsed.role ?? null,
      username: parsed.username ?? null,
    }
  } catch {
    return { token: null, role: null, username: null }
  }
}

// WP #964 — persist auth state to sessionStorage only (per-tab), so tokens do
// not outlive the browser session and parallel logins stay separate. Satellite
// screens pair as displays and never receive the token.
const persistAuthState = (state: StoredAuthState) => {
  try {
    if (typeof window !== "undefined") {
      const serialized = JSON.stringify(state)
      window.sessionStorage.setItem(AUTH_STORAGE_KEY, serialized)
    }
  } catch {
    // Ignore storage errors (private mode / quota)
  }
}

// Older builds kept the token in localStorage under the same key.
const removeLegacyAuthState = () => {
  try {
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(AUTH_STORAGE_KEY)
    }
  } catch {
    // Ignore storage errors (private mode)
  }
}

export const useManagerStore = create<ManagerStore<StatusDataMap>>((set) => {
  removeLegacyAuthState()
  const authState = loadAuthState()

  return {
    ...initialState,
    ...authState,

    setConfig: (config) => set({ config }),

    // #145: patch a single quiz's labelIds in place (label:assigned ack) so the
    // UI reflects an assign/remove immediately, without waiting for the next
    // full CONFIG refresh — and without a component-local copy of server state
    // that a refresh (or a remount racing ahead of it) can silently undo.
    // Server persistence already succeeded by the time this ack arrives; this
    // only keeps the client's own copy of config.quizz in sync with it.
    patchQuizzLabels: (quizzId, labelIds) =>
      set((state) =>
        state.config
          ? {
              config: {
                ...state.config,
                quizz: state.config.quizz.map((q) =>
                  q.id === quizzId ? { ...q, labelIds } : q,
                ),
              },
            }
          : {},
      ),

    // Keep the current stage on a same-game reconnect.
    setGameId: (gameId) =>
      set((state) =>
        state.gameId === gameId
          ? state
          : {
              gameId,
              inviteCode: null,
              status: null,
              players: [],
              totalPlayers: null,
              experienceTransition: null,
              terminalView: null,
              flowerBattleWinnerTeamIds: null,
            },
      ),

    setInviteCode: (inviteCode) => set({ inviteCode }),

    setGamePaused: (gameId, paused) =>
      set((state) =>
        paused
          ? { pausedGameId: gameId }
          : state.pausedGameId === gameId
            ? { pausedGameId: null }
            : state,
      ),
    setRecapProgress: (recapProgress) => set({ recapProgress }),

    // A lobby snapshot carries the total for displays that get no roster.
    setStatus: (name, data) => {
      const lobbyTotal =
        name === "SHOW_ROOM"
          ? (data as StatusDataMap["SHOW_ROOM"] | undefined)?.totalPlayers
          : undefined
      set({
        status: createStatus(name, data),
        ...(lobbyTotal === undefined ? {} : { totalPlayers: lobbyTotal }),
      })
    },
    resetStatus: () => set({ status: null }),

    // The snapshot supersedes a total received before the reconnect.
    setPlayers: (players) => set({ players, totalPlayers: null }),
    // Kick/remove events only reach the host socket. On the projector the total
    // is the only signal that the room emptied, so drop its stale roster too.
    setTotalPlayers: (totalPlayers) =>
      set(totalPlayers === 0 ? { totalPlayers, players: [] } : { totalPlayers }),
    setAwaitingSync: (awaitingSync) => set({ awaitingSync }),
    setPassword: (password) => set({ password }),

    setExperienceTransition: (experienceTransition) =>
      set({
        experienceTransition,
        terminalView: experienceTransition?.terminalView || null,
        // Any earlier phase means another game is running on this screen.
        ...(experienceTransition?.phase === "game_complete"
          ? {}
          : { flowerBattleWinnerTeamIds: null }),
      }),

    setTerminalView: (terminalView) => set({ terminalView }),
    setFlowerBattleWinnerTeamIds: (flowerBattleWinnerTeamIds) =>
      set({ flowerBattleWinnerTeamIds }),

    setToken: (token) => {
      set({ token })
      persistAuthState({ token, role: null, username: null })
    },

    setRole: (role) => {
      set({ role })
      const current = loadAuthState()
      persistAuthState({ token: current.token, role, username: current.username })
    },

    setUsername: (username) => {
      set({ username })
      const current = loadAuthState()
      persistAuthState({ token: current.token, role: current.role, username })
    },

    logout: () => {
      set({ token: null, role: null, username: null })
      persistAuthState({ token: null, role: null, username: null })
    },

    reset: () => {
      // Reset game state only; preserve auth (token/role/username).
      // Only logout() should clear auth. This prevents accidental logout when
      // ending a game.
      const current = loadAuthState()
      set({
        config: initialState.config,
        gameId: initialState.gameId,
        inviteCode: initialState.inviteCode,
        status: initialState.status,
        players: initialState.players,
        totalPlayers: initialState.totalPlayers,
        awaitingSync: initialState.awaitingSync,
        password: initialState.password,
        experienceTransition: initialState.experienceTransition,
        terminalView: initialState.terminalView,
        flowerBattleWinnerTeamIds: initialState.flowerBattleWinnerTeamIds,
        pausedGameId: initialState.pausedGameId,
        recapProgress: initialState.recapProgress,
      })
      persistAuthState(current)
    },
  }
})
