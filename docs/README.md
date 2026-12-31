# Razzoozle Wiki

**Razzoozle** is a self-hosted, open-source live quiz platform and a fork of [Ralex91/Razzia](https://github.com/Ralex91/Razzia).

🔗 **[Live demo](https://rust.razzoozle.xyz)** · [Repository](https://github.com/joehomeskillet/Razzoozle) · README ([EN](../README.md) · [DE](../README.de.md) · [中文](../README.zh.md))

## Pages
- **Design manifesto** ([English](design/MANIFEST.md) · [Deutsch](design/MANIFEST.de.md)) — how the phone, projector and Manager work together
- **[Manager workspace](design/MANAGER_WORKSPACE.md)** — My quizzes, game preparation, cover images and list details
- **[Self-Hosting](Self-Hosting.md)** — Docker, reverse proxy, beamer kiosk, environment variables
- **[Configuration](Configuration.md)** — game settings in the manager UI and PostgreSQL `games_config`, quizzes, question types
- **[Theming](Theming.md)** — Design settings (logo, main colour, sound, motion), local AI imagery
- **[Raz and Zoo](design/CHARACTER_SYSTEM.md)** — character artwork, placement, theme modes and pose workflow

## At a glance
- Host on a big screen, players join from phones with a PIN, fastest correct answers score most.
- Players match answers by colour, shape (▲ ◆ ● ■) and text. Timed questions show the time remaining.
- Gamification (achievements, medals, confetti), team mode, solo play, 6 languages, installable PWA.
- Class mode (Klassen-Modus) for teachers: create classes, manage a student roster with per-student PINs, and assign quizzes to a class with deadlines and attempt limits.
- Manager-driven theming with customizable colors, animations, and templates; local AI image generation (ComfyUI), an MCP server for AI-tool control.

> Razzoozle is an independent open-source project, not affiliated with Kahoot!® or any commercial quiz platform.
