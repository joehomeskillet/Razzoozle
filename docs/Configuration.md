# Configuration

Runtime data lives in `config/` (git-ignored, seeded on first boot).

## Game settings — PostgreSQL (`games_config`)
Open **Game defaults** from the Manager's **Administration** menu. Changes save as you make them. Use **Quiz** to choose the options for the next game.

Global game settings (`team_mode`, `low_latency_enabled`, `low_latency_config`, `join_locked`, `randomize_answers`, `scoring_mode`, `manager_password`, `klassen_enabled`, `end_screen_modes`, `experience_modes_enabled`) are stored in PostgreSQL table `games_config` (`id = 1`, `rust/server/src/db/config.rs`) and updated via the manager UI (`manager:setGameConfig`, `rust/server/src/socket/manager/config.rs`). Editing `config/game.json` does **not** configure the Rust game path.

`lowLatencyMode` JSONB shape (`games_config.low_latency_config`):
```jsonc
{
  "enabled": false,
  "answerAck": true,
  "scoreboardBroadcastThrottleMs": 100
}
```
Scoring is always **server-authoritative** (the server's receive timestamp, never client time).

## Quizzes — `config/quizz/*.json`
Under **Quiz**, create or import a quiz on **My quizzes**. In the question editor, use **Cover image** to choose a cover or keep the automatic suggestion. You can also supply quiz files as JSON.

```jsonc
{
  "subject": "Python Basics",
  "questions": [
    {
      "question": "Which keyword defines a function in Python?",
      "type": "choice",
      "answers": ["func", "def", "function", "fun"],
      "solutions": [1],   // 0-based indices; several = multi-select
      "time": 20,          // seconds to answer (5–120)
      "cooldown": 5,       // seconds before the answer is revealed (3–15)
      "media": { "type": "image", "url": "https://placehold.co/600x400.png" } // optional
    }
  ]
}
```

## Question types
- **choice** — single correct answer (`solutions: [i]`).
- **multiple-select** — several correct answers (`solutions: [i, j, …]`).
- **boolean** — true/false (`answers: ["True", "False"]`).
- **slider** — numeric guess (`min`, `max`, `correct`, `step`).
- **type-answer** — free-text, matched against accepted answers.
- **poll** — opinion poll, no correct answer (results shown as a distribution).
- **sentence-builder** — players tap shuffled word chunks to rebuild a sentence in the correct order.
- **mathematik** — math input; the answer is evaluated numerically.
- **wortarten** — grammar word-types (parts of speech) tagging.
- **sequencing** — put items into the correct order.
- **fill-blank** — fill blanks via dropdown choices in a text.
- **matching** — pair matching left/right items.
- **drop-pin** — place a pin on a target zone of an image.
- **word-cloud** — unscored free-text word cloud.
- **brainstorm** — unscored idea collection.
- **confidence** — unscored self-assessment rating.
- **micro-lesson** — unscored info/lesson slide.

## AI provider
Configured in the manager **AI** tab (Off / local ComfyUI / cloud). Instance-wide settings are stored server-side in `config/` / DB, and personal user API keys are stored encrypted in PostgreSQL (`AI_KEY_ENCRYPTION_KEY`); keys are never sent to clients.
