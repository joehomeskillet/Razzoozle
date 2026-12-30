import { EVENTS } from "@razzoozle/common/constants"
import { isComposingKey } from "@razzoozle/web/features/game/utils/isComposingKey"
import {
  playerNameScalarLength,
  trimWhiteSpace,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
} from "@razzoozle/common/validators/storedName"
import type { RosterEntry } from "@razzoozle/common/types/game/socket"
import Button from "@razzoozle/web/components/Button"
import Card from "@razzoozle/web/components/Card"
import Input from "@razzoozle/web/components/Input"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { FIELD_ERROR } from "@razzoozle/web/features/game/utils/answers"
import { AVATAR_STYLES } from "@razzoozle/web/features/game/utils/dicebear"
import EmojiPinInput from "./EmojiPinInput"
import PlayerNameSelect from "./PlayerNameSelect"

import { useNavigate } from "@tanstack/react-router"
import { AlertTriangle } from "lucide-react"
import { type KeyboardEvent, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

const LOGIN_TIMEOUT_MS = 8000
const CLASS_ROSTER_ERROR_ID = "class-roster-error"
const CLASS_SELECTED_NAME_ID = "class-selected-name"
const CLASS_PIN_LOCKED = "errors:game.classPinLocked"
const MINUTE_MS = 60_000
// Only these say something is wrong with the name itself.
const NAME_ERROR_KEYS = new Set([
  "game:usernameRequired",
  "errors:auth.usernameTooShort",
  "errors:auth.usernameTooLong",
  "errors:game.duplicateName",
])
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

function fieldErrorKey(value: string): string | null {
  const length = playerNameScalarLength(trimWhiteSpace(value))
  if (length === 0) return "game:usernameRequired"
  if (length < USERNAME_MIN_LENGTH) return "errors:auth.usernameTooShort"
  if (length > USERNAME_MAX_LENGTH) return "errors:auth.usernameTooLong"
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
  const { socket, isConnected } = useSocket()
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
  const [pinFocusRequest, setPinFocusRequest] = useState(0)
  const [classError, setClassError] = useState<string | {
    endsAt: number
    minutes: number
    announcedMinutes: number
  } | null>(null)

  const { t } = useTranslation()
  // Translate on render so a language change updates an alert that is already open.
  const klassError = typeof classError === "string" ? t(classError) : ""
  const pinLock = typeof classError === "string" ? null : classError

  useEffect(() => {
    if (!pinLock) return
    const nextChange = pinLock.endsAt - (pinLock.minutes - 1) * MINUTE_MS
    const id = setTimeout(() => {
      const minutes = Math.ceil((pinLock.endsAt - Date.now()) / MINUTE_MS)
      setClassError(minutes > 0 ? { ...pinLock, minutes } : null)
    }, Math.max(1, nextChange - Date.now()))
    return () => clearTimeout(id)
  }, [pinLock])

  // Apply SUCCESS_ROOM stash from Room → Username swap (event is not replayed).
  useEffect(() => {
    if (!pendingRoom) {
      return
    }
    setKlassen(pendingRoom.klassen)
    if (pendingRoom.klassen) {
      setRoster(pendingRoom.roster)
      setClassError(null)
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

  const handleLoginError = (message: string, params?: { inviteCode?: string; retryAfterSeconds?: number }) => {
    // Refuses a PIN of the step before, not this login.
    if (params?.inviteCode) return
    finishSubmit()
    if (klassen) {
      // Name and PIN stay filled for the next attempt.
      const seconds = params?.retryAfterSeconds
      if (message === CLASS_PIN_LOCKED && typeof seconds === "number" && Number.isInteger(seconds) && seconds > 0 && seconds <= 300) {
        const minutes = Math.ceil(seconds / 60)
        setClassError({ endsAt: Date.now() + seconds * 1000, minutes, announcedMinutes: minutes })
      } else {
        setClassError(classServerErrorKey(message))
      }
      return
    }
    setErrorKey(serverErrorKey(message))
    inputRef.current?.focus()
  }

  // The answer to a login under way is lost with the connection. The server gives
  // the same name back to this device, so the child can send it again.
  useEffect(() => {
    if (!isConnected) finishSubmit()
  }, [isConnected])

  const startSubmit = () => {
    setIsSubmitting(true)
    submitTimeout.current = setTimeout(() => handleLoginError(GENERAL_JOIN_ERROR_KEY), LOGIN_TIMEOUT_MS)
  }

  const handleLoginFreeText = () => {
    if (!gameId || !isConnected || submitTimeout.current !== undefined) {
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
    if (!gameId || !isConnected || submitTimeout.current !== undefined || selectedStudentId === null || emojiPin.some((e) => !e)) {
      return
    }

    // Find selected student to get display name
    const selectedStudent = roster.find((s) => s.studentId === selectedStudentId)
    if (!selectedStudent) {
      return
    }

    // Drop the previous alert so the same rejection mounts a new one and is read again.
    setClassError(null)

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
    if (event.key === "Enter" && !isComposingKey(event)) {
      if (klassen) {
        handleLoginClassMode()
      } else {
        handleLoginFreeText()
      }
    }
  }

  useEvent(EVENTS.GAME.SUCCESS_ROOM, (roomPayload) => {
    // A late answer to a PIN that was discarded in the step before.
    if (roomPayload?.gameId !== gameId) return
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
      setClassError(null)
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

    navigate({ to: "/party/$gameId", params: { gameId: payload.gameId } })
  })

  // Class mode, including an empty roster. The free-text form would hide klassError.
  if (klassen) {
    const hasNames = roster.length > 0
    return (
      <Card className="max-w-80">
        <div className="space-y-4">
          {/* Heading */}
          {hasNames && (
            <div>
              <h2 className="text-lg font-bold text-field-ink">
                {t("game:classJoin.heading", {
                  defaultValue: "Select your name to join",
                })}
              </h2>
              <p className="mt-1 text-sm text-field-ink/70">
                {t("game:classJoin.subheading", {
                  defaultValue: "Find yourself in the class list",
                })}
              </p>
            </div>
          )}

          {/* Player name select */}
          <div>
            {hasNames && (
              <label htmlFor="student-search" className="sr-only">
                {t("game:classJoin.selectName")}
              </label>
            )}
            <PlayerNameSelect
              roster={roster}
              value={selectedStudentId}
              onChange={(studentId) => {
                setSelectedStudentId(studentId)
                setClassError(null)
                setPinFocusRequest((count) => count + 1)
              }}
              disabled={isSubmitting}
              describedBy={
                klassError && selectedStudentId === null ? CLASS_ROSTER_ERROR_ID : undefined
              }
              selectedNameId={CLASS_SELECTED_NAME_ID}
            />
          </div>

          {/* Emoji PIN input */}
          {hasNames && selectedStudentId !== null && (
            <div>
              <EmojiPinInput
                focusRequest={pinFocusRequest}
                value={emojiPin}
                onChange={(next) => {
                  setEmojiPin(next)
                  setClassError(null)
                }}
                error={klassError || undefined}
                disabled={isSubmitting}
              />
            </div>
          )}

          {/* Before a name is chosen there is no PIN field to describe. */}
          {klassError && !(hasNames && selectedStudentId !== null) && (
            <p
              id={CLASS_ROSTER_ERROR_ID}
              role="alert"
              className={FIELD_ERROR}
            >
              <AlertTriangle aria-hidden="true" className="size-4 shrink-0" />
              {klassError}
            </p>
          )}

          {pinLock && (
            <p role="alert" className={FIELD_ERROR}>
              <AlertTriangle aria-hidden="true" className="size-4 shrink-0" />
              <span className="sr-only">
                {t(CLASS_PIN_LOCKED, { count: pinLock.announcedMinutes, minutes: pinLock.announcedMinutes })}
              </span>
              <span aria-hidden="true" className="tabular-nums">
                {t(CLASS_PIN_LOCKED, { count: pinLock.minutes, minutes: pinLock.minutes })}
              </span>
            </p>
          )}

          {/* Submit button */}
          {hasNames && (
            <Button
              data-testid="class-join-submit"
              className="mt-6 w-full"
              onClick={handleLoginClassMode}
              disabled={isSubmitting || !isConnected || selectedStudentId === null || emojiPin.some((e) => !e)}
              aria-busy={isSubmitting}
              aria-describedby={selectedStudentId !== null ? CLASS_SELECTED_NAME_ID : undefined}
              variant="primary"
            >
              {t(isConnected ? "game:classJoin.submit" : "common:reconnecting")}
            </Button>
          )}
        </div>
      </Card>
    )
  }

  // Free-text flow (original)
  const isNameError = errorKey !== null && NAME_ERROR_KEYS.has(errorKey)
  // Sits under the name if it is about the name, otherwise before the button.
  const errorAlert = errorKey && (
    <p
      id="username-error"
      role="alert"
      className={FIELD_ERROR}
    >
      <AlertTriangle aria-hidden="true" className="size-4 shrink-0" />
      {t(errorKey)}
    </p>
  )

  return (
    <Card className="max-w-80 gap-0">
      {/* With two fields the placeholders alone no longer tell them apart once filled. */}
      <label
        htmlFor="username"
        className={requireIdentifier ? "mb-1 text-sm font-semibold text-field-ink" : "sr-only"}
      >
        {t("game:usernameLabel")}
      </label>
      <Input
        data-testid="username-input"
        id="username"
        ref={inputRef}
        className="text-center text-lg placeholder:text-field-ink/70"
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
        autoComplete="nickname"
        autoCapitalize="words"
        aria-invalid={isNameError}
        aria-describedby={errorKey ? "username-error" : undefined}
      />
      {isNameError && errorAlert}
      {requireIdentifier && (
        <>
          <label htmlFor="identifier" className="mt-4 mb-1 text-sm font-semibold text-field-ink">
            {t("game:join.identifier")}
          </label>
          <Input
            id="identifier"
            className="text-center text-lg placeholder:text-field-ink/70"
            value={identifier}
            readOnly={isSubmitting}
            onChange={(e) => setIdentifier(e.target.value)}
            placeholder={t("game:join.identifier")}
            autoComplete="off"
            aria-describedby="identifier-hint"
          />
          <p id="identifier-hint" className="mt-1 text-sm text-field-ink/70">
            {t("game:join.identifierHint")}
          </p>
        </>
      )}
      {!isNameError && errorAlert}
      <Button
        data-testid="join-submit"
        className="mt-4"
        onClick={handleLoginFreeText}
        disabled={isSubmitting || !isConnected}
        aria-busy={isSubmitting}
      >
        {t(isConnected ? "game:classJoin.submit" : "common:reconnecting")}
      </Button>
    </Card>
  )
}

export default Username
