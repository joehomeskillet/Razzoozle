import { EVENTS } from "@razzoozle/common/constants"
import type { RosterEntry } from "@razzoozle/common/types/game/socket"
import Button from "@razzoozle/web/components/Button"
import Card from "@razzoozle/web/components/Card"
import Input from "@razzoozle/web/components/Input"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { AVATAR_STYLES } from "@razzoozle/web/features/game/utils/dicebear"
import { hasChunkFailure, refetchChunks } from "@razzoozle/web/utils/chunkRecovery"
import EmojiPinInput from "./EmojiPinInput"
import PlayerNameSelect from "./PlayerNameSelect"

import { useNavigate } from "@tanstack/react-router"
import { AlertTriangle } from "lucide-react"
import { type KeyboardEvent, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

const USERNAME_MIN_LENGTH = 4
const USERNAME_MAX_LENGTH = 20
const LOGIN_TIMEOUT_MS = 8000
const REFETCH_TIMEOUT_MS = 5000
const CLASS_ROSTER_ERROR_ID = "class-roster-error"
// Non-key server payloads. Not game:usernameRequired — that copy means the field was empty.
const GENERAL_JOIN_ERROR_KEY = "game:joinTimeout"
const CLASS_JOIN_ERROR_KEY = "game:classJoin.error"
const ERRORS_KEY = /^errors:[A-Za-z][A-Za-z0-9]*\.[A-Za-z][A-Za-z0-9]*$/
// Keep credential failures generic in class mode.
const CLASS_CREDENTIAL_KEYS = new Set([
  "errors:game.invalidCredentials",
  "errors:game.duplicateName",
])
const CLASS_JOIN_REASON_KEYS = new Set([
  // No oracle: the roster already marks joined names for everyone.
  "errors:game.alreadyJoined",
  "errors:game.locked",
  "errors:game.gameFull",
  "errors:game.gameEnded",
  "errors:game.notFound",
  "errors:game.expired",
  "errors:game.invalidPayload",
  "errors:game.playerAlreadyConnected",
  "errors:game.serverBusy",
  "errors:auth.usernameTooShort",
  "errors:auth.usernameTooLong",
  "errors:avatar.tooLarge",
])

// ponytail: SoloNameScreen has its own fieldErrorKey. A shared module would be a new file outside this fix.
function fieldErrorKey(value: string): string | null {
  const trimmed = value.trim()
  if (trimmed.length === 0) return "game:usernameRequired"
  if (trimmed.length < USERNAME_MIN_LENGTH) return "errors:auth.usernameTooShort"
  return null
}

function serverErrorKey(message: string): string {
  return ERRORS_KEY.test(message) ? message : GENERAL_JOIN_ERROR_KEY
}

function classServerErrorKey(message: string): string {
  if (CLASS_CREDENTIAL_KEYS.has(message)) return CLASS_JOIN_ERROR_KEY
  if (CLASS_JOIN_REASON_KEYS.has(message)) return message
  return GENERAL_JOIN_ERROR_KEY
}

const Username = () => {
  const { socket } = useSocket()
  const { gameId, login, setAvatar, pendingRoom, clearPendingRoom } =
    usePlayerStore()
  const navigate = useNavigate()

  // Free-text flow state
  const [username, setUsername] = useState("")
  const [errorKey, setErrorKey] = useState<string | null>(null)
  const [identifier, setIdentifier] = useState("")
  const [requireIdentifier, setRequireIdentifier] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const submitTimeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  // Class-mode flow state
  const [klassen, setKlassen] = useState(false)
  const [roster, setRoster] = useState<RosterEntry[]>([])
  const [selectedStudentId, setSelectedStudentId] = useState<number | null>(null)
  const [emojiPin, setEmojiPin] = useState<string[]>(["", "", "", ""])
  const [klassErrorKey, setKlassErrorKey] = useState<string | null>(null)

  const { t } = useTranslation()
  // Translate on render so a language change updates an alert that is already open.
  const klassError = klassErrorKey ? t(klassErrorKey) : ""

  // Apply SUCCESS_ROOM stash from Room → Username swap (event is not replayed).
  useEffect(() => {
    if (!pendingRoom) {
      return
    }
    setKlassen(pendingRoom.klassen)
    if (pendingRoom.klassen) {
      setRoster(pendingRoom.roster)
      setKlassErrorKey(null)
    } else {
      setRequireIdentifier(pendingRoom.requireIdentifier)
    }
    clearPendingRoom()
  }, [pendingRoom, clearPendingRoom])

  useEffect(() => () => clearTimeout(submitTimeout.current), [])

  const finishSubmit = () => {
    clearTimeout(submitTimeout.current)
    submitTimeout.current = undefined
    setIsSubmitting(false)
  }

  const handleLoginError = (message: string) => {
    finishSubmit()
    if (klassen) {
      // Name and PIN stay filled for the next attempt.
      setKlassErrorKey(classServerErrorKey(message))
      return
    }
    setErrorKey(serverErrorKey(message))
    inputRef.current?.focus()
  }

  const startSubmit = () => {
    setIsSubmitting(true)
    submitTimeout.current = setTimeout(() => handleLoginError(GENERAL_JOIN_ERROR_KEY), LOGIN_TIMEOUT_MS)
  }

  const handleLoginFreeText = () => {
    if (!gameId || submitTimeout.current !== undefined) {
      return
    }

    const validationError = fieldErrorKey(username)
    if (validationError) {
      setErrorKey(validationError)
      inputRef.current?.focus()

      return
    }

    setErrorKey(null)
    const style =
      AVATAR_STYLES[Math.floor(Math.random() * AVATAR_STYLES.length)]!
    const seed =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${username}-${Date.now()}`
    const avatar = `dicebear:${style}:${seed}`

    startSubmit()
    setAvatar(avatar)
    socket.emit(EVENTS.PLAYER.LOGIN, {
      gameId,
      data: {
        username,
        avatar,
        ...(requireIdentifier && identifier.trim() ? { identifier: identifier.trim() } : {}),
      },
    })
  }

  const handleLoginClassMode = () => {
    if (!gameId || submitTimeout.current !== undefined || selectedStudentId === null || emojiPin.some((e) => !e)) {
      return
    }

    // Find selected student to get display name
    const selectedStudent = roster.find((s) => s.studentId === selectedStudentId)
    if (!selectedStudent) {
      return
    }

    // Drop the previous alert so the same rejection mounts a new one and is read again.
    setKlassErrorKey(null)

    const style =
      AVATAR_STYLES[Math.floor(Math.random() * AVATAR_STYLES.length)]!
    const seed =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${selectedStudent.displayName}-${Date.now()}`
    const avatar = `dicebear:${style}:${seed}`

    startSubmit()
    setAvatar(avatar)
    socket.emit(EVENTS.PLAYER.LOGIN, {
      gameId,
      data: {
        username: selectedStudent.displayName,
        studentId: selectedStudentId,
        emojiPin,
        avatar,
      },
    })
  }

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter") {
      if (klassen) {
        handleLoginClassMode()
      } else {
        handleLoginFreeText()
      }
    }
  }

  useEvent(EVENTS.GAME.SUCCESS_ROOM, (roomPayload) => {
    finishSubmit()
    // Extract klassen and roster
    const isKlassen =
      typeof roomPayload === "object" &&
      roomPayload !== null &&
      "klassen" in roomPayload
        ? roomPayload.klassen ?? false
        : false

    const rosterData =
      typeof roomPayload === "object" &&
      roomPayload !== null &&
      "roster" in roomPayload &&
      Array.isArray(roomPayload.roster)
        ? roomPayload.roster
        : []

    setKlassen(isKlassen)
    if (isKlassen) {
      setRoster(rosterData)
      // Clear any previous errors when reconnecting
      setKlassErrorKey(null)
    }

    // For free-text flow, extract requireIdentifier (backward compat)
    if (!isKlassen) {
      const require =
        typeof roomPayload === "object" &&
        roomPayload !== null &&
        "requireIdentifier" in roomPayload
          ? roomPayload.requireIdentifier ?? false
          : false
      setRequireIdentifier(require)
    }
  })

  useEvent(EVENTS.GAME.ERROR_MESSAGE, handleLoginError)

  useEvent(EVENTS.GAME.SUCCESS_JOIN, (payload) => {
    // Keep the form locked until navigation unmounts it.
    clearTimeout(submitTimeout.current)
    if (payload.playerToken) {
      localStorage.setItem(`player_token:${payload.gameId}`, payload.playerToken)
    }
    login(klassen ? roster.find((s) => s.studentId === selectedStudentId)?.displayName || "" : username)

    const openGame = (reloadDocument: boolean) =>
      navigate({ to: "/party/$gameId", params: { gameId: payload.gameId }, reloadDocument })
    if (!hasChunkFailure()) {
      openGame(false)
      return
    }
    // After a failed preload only a new document can load the game. The player
    // token stored above brings the player back in.
    const open = () => openGame(true)
    const request = new AbortController()
    setTimeout(() => request.abort(), REFETCH_TIMEOUT_MS)
    refetchChunks(request.signal).then(open, open)
  })

  // Class mode, including an empty roster. The free-text form would hide klassError.
  if (klassen) {
    return (
      <Card>
        <div className="space-y-4">
          {/* Heading */}
          <div>
            <h2 className="text-lg font-bold text-field-ink">
              {t("game:classJoin.heading", {
                defaultValue: "Select your name to join",
              })}
            </h2>
            <p className="mt-1 text-sm text-ink-muted">
              {t("game:classJoin.subheading", {
                defaultValue: "Find yourself in the class list",
              })}
            </p>
          </div>

          {/* Player name select */}
          <div>
            <label htmlFor="student-search" className="sr-only">
              {t("game:classJoin.selectName")}
            </label>
            <PlayerNameSelect
              roster={roster}
              value={selectedStudentId}
              onChange={setSelectedStudentId}
              disabled={isSubmitting}
              describedBy={
                klassError && selectedStudentId === null ? CLASS_ROSTER_ERROR_ID : undefined
              }
            />
          </div>

          {/* Emoji PIN input */}
          {selectedStudentId !== null && (
            <div>
              <EmojiPinInput
                value={emojiPin}
                onChange={setEmojiPin}
                error={klassError || undefined}
                disabled={isSubmitting}
              />
            </div>
          )}

          {/* Before a name is chosen there is no PIN field to describe. */}
          {klassError && selectedStudentId === null && (
            <p
              id={CLASS_ROSTER_ERROR_ID}
              role="alert"
              className="mt-2 flex items-center gap-2 rounded-lg bg-state-wrong-soft p-3 text-sm font-medium text-field-ink"
            >
              <AlertTriangle aria-hidden="true" className="size-4 shrink-0" />
              {klassError}
            </p>
          )}

          {/* Submit button */}
          <Button
            data-testid="class-join-submit"
            className="mt-6 w-full"
            onClick={handleLoginClassMode}
            disabled={isSubmitting || selectedStudentId === null || emojiPin.some((e) => !e)}
            aria-busy={isSubmitting}
            variant="primary"
          >
            {selectedStudentId !== null
              ? t("game:classJoin.submitAs", {
                  defaultValue: "Join as {{name}}",
                  name: roster.find((s) => s.studentId === selectedStudentId)
                    ?.displayName || "",
                })
              : t("game:classJoin.submit")}
          </Button>
        </div>
      </Card>
    )
  }

  // Free-text flow (original)
  return (
    <Card>
      <label htmlFor="username" className="sr-only">
        {t("game:usernameLabel")}
      </label>
      <Input
        data-testid="username-input"
        id="username"
        ref={inputRef}
        className="text-center"
        value={username}
        readOnly={isSubmitting}
        onChange={(e) => {
          setUsername(e.target.value)

          if (errorKey) {
            setErrorKey(null)
          }
        }}
        onKeyDown={handleKeyDown}
        placeholder={t("game:usernamePlaceholder")}
        minLength={USERNAME_MIN_LENGTH}
        maxLength={USERNAME_MAX_LENGTH}
        autoComplete="nickname"
        autoCapitalize="words"
        aria-invalid={errorKey !== null}
        aria-describedby={errorKey ? "username-error" : undefined}
      />
      {errorKey && (
        <p
          id="username-error"
          role="alert"
          className="mt-2 rounded-lg bg-state-wrong-soft px-3 py-2 text-sm font-semibold text-field-ink"
        >
          {t(errorKey)}
        </p>
      )}
      {requireIdentifier && (
        <>
          <label htmlFor="identifier" className="sr-only">
            {t("game:join.identifier")}
          </label>
          <Input
            id="identifier"
            className="mt-2 text-center"
            value={identifier}
            readOnly={isSubmitting}
            onChange={(e) => setIdentifier(e.target.value)}
            placeholder={t("game:join.identifier")}
            autoComplete="off"
            aria-describedby="identifier-hint"
          />
          <p id="identifier-hint" className="mt-1 text-xs text-gray-500">
            {t("game:join.identifierHint")}
          </p>
        </>
      )}
      <Button
        data-testid="join-submit"
        className="mt-4"
        onClick={handleLoginFreeText}
        disabled={isSubmitting}
        aria-busy={isSubmitting}
      >
        {t("common:submit")}
      </Button>
    </Card>
  )
}

export default Username
