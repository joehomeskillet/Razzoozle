<div align="center">

<img src="docs/screenshots/hero.webp" width="640" alt="Pantalla de bienvenida de Razzoozle con entrada de PIN" />

# Razzoozle

### Cuestionarios en directo de código abierto, alojados en tu servidor, para la pantalla grande y el móvil.

[English](README.md) · [Deutsch](README.de.md) · 🌐 **Español** · [Français](README.fr.md) · [Italiano](README.it.md) · [中文](README.zh.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-1A4460.svg)](LICENSE)
![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-CE422B?logo=rust&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-5A0FC8?logo=pwa&logoColor=white)
![9210 pruebas superadas](https://img.shields.io/badge/tests-9210%20passed-26B6B0)

**[▶ Demo en vivo](https://rust.razzoozle.xyz)** · **[🌐 Galería](https://joehomeskillet.github.io/Razzoozle/)** · **[📚 Documentación](docs/)** · **[Reportar un problema](https://github.com/joehomeskillet/Razzoozle/issues)** · *derivado de [Ralex91/Razzia](https://github.com/Ralex91/Razzia)*

</div>

---

## ¿Qué es Razzoozle?

Razzoozle es una plataforma de cuestionarios en tiempo real autoalojada para aulas, eventos y noches de juegos. Un anfitrión abre una partida en la pantalla grande, los jugadores se unen desde sus móviles con un PIN, y las respuestas correctas más rápidas puntúan más. Es un fork amigable de [**Ralex91/Razzia**](https://github.com/Ralex91/Razzia) con una pestaña de diseño para el moderador, gamificación, juego en equipo e individual, e imágenes locales de IA — manteniendo la experiencia clásica de presentador de azulejos de colores + teléfono.

En la versión 10.4, Raz, la tarjeta turquesa de preguntas, y Zoo, la cúpula naranja, sustituyen al lago de montaña. Aparecen en el borde de la página de inicio, la sala de espera y algunas pantallas de juego. El móvil y el proyector comparten superficies planas, esquinas definidas y líneas divisorias claras.

> Proyecto de código abierto independiente. No afiliado a, respaldado por, o conectado a Kahoot!® o cualquier otra plataforma comercial de cuestionarios.

---

## Inicio rápido

### Opción 1: Desarrollo local

Requiere Node.js 22.13 o posterior, pnpm 11.5.1 y Rust (según `rust/rust-toolchain.toml`).

```bash
git clone https://github.com/joehomeskillet/Razzoozle.git
cd Razzoozle
pnpm install
pnpm --filter @razzoozle/web run dev
```

Para tu primera partida en directo, [prepara una base de datos PostgreSQL local vacía y configura el primer administrador](CONTRIBUTING.md#first-local-live-game). En una segunda terminal, define `DATABASE_URL` con esa base de datos y ejecuta `migrate`. Define `BOOTSTRAP_ADMIN_USER` y `BOOTSTRAP_ADMIN_PASSWORD` antes de `serve` para que el servidor cree el primer administrador al arrancar. Vite redirige `/api`, `/socket.io` y `/_rust` a `localhost:3020`.

```bash
cargo run --manifest-path rust/Cargo.toml --bin razzoozle-server -- migrate
CONFIG_PATH=./config cargo run --manifest-path rust/Cargo.toml --bin razzoozle-server -- serve
```

Abre `http://localhost:3000/manager` e inicia sesión con el administrador inicial. En **Quiz**, crea o importa un cuestionario y abre su sala de espera.

### Opción 2: Docker (recomendado para producción)

Usa [docker-compose.yaml](docker-compose.yaml) para PostgreSQL (`postgres:16.4-alpine`), el servicio de ejecución única `migrate` y el servicio `app` (enlazado a un puerto loopback efímero en `127.0.0.1` para el puerto interno `3020`; consúltalo con `docker compose port app 3020`). Sigue la guía de **[autoalojamiento](docs/Self-Hosting.md)** para configurar la cuenta inicial de administración y el proxy inverso. Antes de iniciar los servicios con una base de datos existente, haz una copia de seguridad y [verifica el registro de migraciones](docs/operations/migrations.md#pre-sqlx-baseline-initialization-for-existing-databases).

<div align="center">
<img src="docs/screenshots/start.webp" width="680" alt="Sala de espera del anfitrión con el PIN de la partida y el código QR" />
</div>

Abre `/manager` a través del proxy inverso. El proxy debe reescribir `/_rust/socket.io/` como `/socket.io/`. Abrir directamente el puerto del servidor puede cargar la página. Unirse a partidas y controlarlas en directo requiere la reescritura.

---

## ✦ Lo que Razzoozle agrega sobre Razzia

| | Característica |
| --- | --- |
| 🎨 | **Diseño** — logo, color principal, sonido, movimiento y figuras con vista previa del proyector y el móvil. Los colores demasiado claros para un texto legible se oscurecen. |
| 🖼️ | **Portadas de los cuestionarios** — elige una **Portada** en el editor de preguntas o conserva la sugerencia con **Automática**. |
| ▲ ◆ ● ■ | El [manifiesto de diseño](docs/design/MANIFEST.md) explica cómo reconocer las mismas respuestas en el móvil y en la pantalla grande. |
| 🎯 | **Pantallas de juego** — el proyector sigue la disposición del móvil, con la pregunta encima de las casillas de respuesta y una barra de tiempo. En las preguntas de selección, las mismas formas identifican las respuestas en ambas pantallas. |
| 🧑‍🎨 | **Avatares de jugadores** — por defecto se asigna un avatar de Raz o Zoo, con distintos colores y accesorios. Los avatares aparecen en la sala de espera, la clasificación, el podio y los premios. |
| 🏆 | **Trofeos** — 13 logros representados como fichas cuadradas con un símbolo cada una. La galería personal separa los trofeos obtenidos de los que quedan por ganar. La partida también incluye rachas, confeti y avisos sonoros. |
| 🥇 | **Resumen de premios de fin de juego** — una secuencia de superlativos animados (dedo más rápido, mayor escalador, racha más larga, niño regreso…) mostrando avatar y nombre de cada ganador, auto-paced en autoplay. |
| 👥 | **Modos de juego y equipo** — cuestionario clásico más 3 modos visuales (`pyramidClimb`, `deepSeaEscape`, `flowerBattle`), equipos rojo / azul / verde / amarillo (`self` o `auto` + equilibrio), puntuación (`speed` vs `accuracy`), pantallas finales (`full`/`top3`/`private`) y modo de baja latencia (`lowLatencyMode`). |
| 📱 | **Individual, práctica y estudio** — juega en solitario en `/quizz/:id/solo` (con historial de puntuaciones) o `/quizz/:id/practice`. El modo estudio (`/quizz/:id/study`) muestra las soluciones desde el principio. En solitario aparecen tras un error. Los propietarios y administradores siempre tienen acceso. Cualquier persona con el ID de un cuestionario `public`, `link` u `org` puede ver las soluciones sin iniciar sesión, salvo si hay una tarea con nota abierta o una partida en directo, incluida la sala de espera. La lista pública solo muestra cuestionarios `public`. |
| 🏫 | **Modo de clase para escuelas** — un modo de maestro opcional: crear clases, gestionar una lista de estudiantes (agregar estudiantes, moverlos entre clases, eliminar), dar a cada estudiante su propio PIN de 4 emojis y asignar un cuestionario a una clase completa con fecha límite, límite de intentos y, si se desea, soluciones tras la fecha límite, mediante enlace o código QR. Los niños pueden continuar en otro dispositivo. El docente ve quién ha entregado, cada intento y, por pregunta, cuántos alumnos la acertaron en su mejor intento, y puede descargar un archivo CSV. |
| ✍️ | **Diecisiete tipos de preguntas** — `choice`, `boolean`, `slider`, `multiple-select`, `type-answer`, `sentence-builder`, `mathematik`, `wortarten`, `sequencing`, `fill-blank`, `matching`, `drop-pin` y 5 formatos sin puntuación (`poll`, `word-cloud`, `brainstorm`, `confidence`, `micro-lesson`), además de los azulejos de respuesta de color clásicos. |
| 📳 | **Háptica móvil** — vibración opcional en los teléfonos de los jugadores para la cuenta atrás y las respuestas, compatible con el movimiento reducido. |
| 🔗 | **Resultados compartibles** — vistas previas de enlace por resultado ricas (despliegue de Open Graph), página de resultados con llamadas de "juega tú mismo / aloja el tuyo" y calcomanías de ganadores descargables. |
| 🤝 | **Preguntas comunitarias** — página de envío público con cola de moderación del administrador, plus catálogo de preguntas reutilizable y archivo de cuestionarios. |
| 🖼️ | **Imágenes IA locales** — generar imágenes de preguntas/temas en el dispositivo a través de ComfyUI (Z-Image), o conectar proveedores de nube — las claves permanecen en el servidor. |
| 🌍 | **6 idiomas + PWA** — inglés, alemán, francés, español, italiano, chino (`9` namespaces cada uno); instalable, consciente del modo sin conexión. |
| 📺 | **Kiosko de proyector + recuperación tras reinicio** — vistas `/display` y `/satellite`, modo de baja latencia, puntos de control automáticos del estado de juego y de la bandeja de salida de resultados, gracia de reconexión (`10 s`) y servidor MCP para el control con herramientas de IA. |
| 🎛️ | **Acciones en grupo en la consola** — selecciona varias entradas y gestiónalas juntas. |

La versión 10.5.3 registró **9210 pruebas superadas** (7089 de web, 374 de common y 1747 en la ejecución predeterminada del workspace de Rust). Además, 3349 comprobaciones de diseño y 345 pruebas de extremo a extremo se ejecutan en Chromium. Las pruebas de integración con PostgreSQL se ejecutan por separado con `rust/gate.sh`.

Las protecciones del servidor incluyen una lista de permitidos contra path traversal, límites de 100 partidas activas y 200 jugadores por partida, límites de 1200 solicitudes individuales por minuto y clave y de 60 creaciones de partidas por hora y cuenta, limitación de intentos de inicio de sesión y de PIN, y tokens de anfitrión emitidos por el servidor. La imagen Docker incluye una comprobación de actividad (`rust/Dockerfile`). Probado históricamente con **600 jugadores concurrentes**.

---

## Teléfonos antiguos

- **Objetivos de compilación:** Vite apunta a `chrome100` e `ios16.0`. Los dispositivos de referencia son un teléfono Android de 2018 con Chrome 100 y un iPhone 8 con iOS 16.0.
- **Cobertura de diseño:** [Playwright](e2e/playwright.config.ts) ejecuta Chromium. Las [pruebas de viewport del jugador](e2e/live-answers.spec.ts) usan tamaños verticales de `375×667`, `390×844` y `440×956` píxeles CSS.
- **Dispositivos físicos:** la compatibilidad y el rendimiento en esos dos dispositivos de referencia no están verificados.

---

## Experiencia de juego

### Pantalla de presentador y anfitrión

En la sala de espera del proyector, la dirección de acceso, el PIN y el código QR aparecen en el centro, con los nombres de los jugadores a ambos lados. Durante la partida, la solución se muestra en la misma disposición que la pregunta. Cuando el anfitrión pausa la partida, el proyector, la pantalla vinculada y los móviles muestran una pantalla de pausa.

<div align="center">
<img src="docs/screenshots/presenter.webp" width="680" alt="Pantalla de presentador con azulejos de respuesta grandes, temporizador y contador de respuestas recibidas" />
</div>

### Teléfonos de jugadores y clientes de escritorio

Los jugadores se unen desde dispositivos móviles o escritorios y responden en una pantalla propia, con la pregunta, sus respuestas y una cuenta atrás:

<div align="center">

| Jugador móvil | Jugador de escritorio |
| :---: | :---: |
| <img src="docs/screenshots/phone.webp" width="280" alt="Vista de jugador móvil con pregunta y botones de respuesta" /> | <img src="docs/screenshots/desktop.webp" width="420" alt="Vista de jugador de escritorio con azulejos de respuesta" /> |

</div>

### Selección de avatar

En la sala de espera, los jugadores pueden cambiar de avatar, ver otro conjunto de caras o subir una foto. Con las figuras desactivadas, el selector ofrece caras de DiceBear. Los avatares guardados en partidas anteriores siguen apareciendo.

<div align="center">
<img src="docs/screenshots/avatar.webp" width="420" alt="Selección de avatar en la sala de espera del jugador" />
</div>

### Tareas para una clase

Asigna un cuestionario a una clase con fecha de entrega y número de intentos. Los alumnos eligen su nombre, escriben su PIN de emojis y pueden parar y seguir más tarde. Las soluciones aparecen solo si el docente las habilita y ninguna tarea abierta usa el cuestionario:

<div align="center">

| Alumno | Docente |
| :---: | :---: |
| <img src="docs/screenshots/assignment-child.webp" width="240" alt="Lista de nombres y PIN de emojis en un teléfono" /> | <img src="docs/screenshots/assignment-report.webp" width="480" alt="Resultados de una tarea con el estado y la puntuación de cada alumno" /> |

</div>

---

## Consola de gestión

El menú **Quiz** abre **Mis quizzes**, la página inicial de la consola. Selecciona un cuestionario a la izquierda para preparar la próxima partida a la derecha. En otras páginas, como **Resultados**, los detalles de la entrada seleccionada aparecen junto a la lista. En pantallas estrechas, el panel de detalles se abre desde abajo. Raz es el icono de la aplicación.

<div align="center">
<img src="docs/screenshots/manager.webp" width="680" alt="Mis quizzes a la izquierda y preparación de la próxima partida a la derecha" />
</div>

---

## Diseño

Abre **Diseño** en el menú **Administración**. Configura el logo, el color principal, el sonido y el movimiento con una vista previa del proyector y el móvil. En **Personajes**, elige el modo completo, reducido o desactivado. Con un logo o un nombre de aplicación propio, los personajes quedan desactivados hasta que elijas otro modo.

<div align="center">
<img src="docs/screenshots/admin.webp" width="680" alt="Panel de control de diseño del moderador con configuración de temas y vista previa en vivo" />
</div>

---

## Servidor Rust

El backend de Razzoozle es un **servidor Rust** (`axum` + `socketioxide`, seguro en memoria y ligero) que cubre todos los flujos de juego, moderador, jugador y pantalla y se comunica por Socket.IO con el cliente React. **PostgreSQL** guarda los cuestionarios creados en el panel, cuentas, clases, tareas, resultados, temas, medios/plugins y la configuración de juego (`db/migrations/001`–`031`). Al arrancar, el servidor carga los archivos JSON de cuestionarios de `quizz/` bajo `CONFIG_PATH` solo si la base de datos no aporta ningún cuestionario.

El servidor reanuda las partidas en curso desde el último punto de control utilizable bajo `CONFIG_PATH`. Una parada brusca puede perder los cambios posteriores al último punto de control correcto. Si la instantánea falta, no se puede leer, está dañada o es incompatible, no se restaura ninguna partida desde ella. Consulta [Copia de seguridad y recuperación tras reinicio](docs/Self-Hosting.md#backup-and-restart-recovery).

**→ Interna de Rust, construcción & pruebas: [`rust/README.md`](rust/README.md)**

---

## Desarrollado agenticamente

Razzoozle se desarrolla casi en su totalidad mediante agentes de codificación de IA, dirigidos por una persona. Modelos de varios proveedores lo construyen, lo prueban y lo revisan juntos.

| Agente | Rol |
| --- | --- |
| Claude Opus 5.6 (Anthropic) | Orquestación, integración e implementación |
| Claude Sonnet 5.6 (Anthropic) | Paquetes de trabajo más pequeños y bien definidos |
| Codex con GPT-6.2 Sol y GPT-6.3 Astra (OpenAI) | Implementación, diseño y revisión independiente |
| Grok 4.7 (xAI) | Implementación y búsqueda de errores |
| Gemini 4 Carbon, Hydrogen y Neon (Google) | Segundas opiniones, implementación y clasificación |
| Modelos abiertos (Qwen, DeepSeek, Nemotron) | Tareas pequeñas y comprobaciones rápidas |
| Inferencia local | OpenVINO en Intel Arc |
| Playwright | Pruebas de extremo a extremo de partidas completas |

Una persona marca la dirección y decide sobre el diseño y las versiones. Los cambios grandes de un modelo los revisa un modelo de otro proveedor, y las pruebas deben pasar antes de publicar una versión.

---

## Configuración y documentación

Edita los cuestionarios y los ajustes de juego en la interfaz del panel. El servidor Rust los guarda en PostgreSQL (`quizzes` y `games_config`). Haz copias de seguridad de PostgreSQL y del volumen `config`. Consulta **[docs/](docs/)**: [Autoalojamiento](docs/Self-Hosting.md) · [Configuración](docs/Configuration.md) · [Temas](docs/Theming.md) · [Modo de baja latencia](docs/LOW-LATENCY-MODE.md).

---

## Contribuir

Los issues y pull requests son bienvenidos. Ejecuta `pnpm verify` (`tokens:gate`, typecheck, lint y pruebas JS/TS), `pnpm i18n:check` y `bash rust/gate.sh` (Rust fmt, clippy, pruebas del workspace y de la base de datos) antes de abrir una PR. Ver [CONTRIBUTING.md](CONTRIBUTING.md).

---

## Créditos y licencia

Un fork de [**Ralex91/Razzia**](https://github.com/Ralex91/Razzia) — gracias a los autores originales. El código se publica bajo la **[Licencia MIT](LICENSE)** (© 2024 Ralex, © 2026 colaboradores de Razzoozle). Los personajes Raz y Zoo y el logotipo de Razzoozle no están incluidos: solo pueden usarse como parte de Razzoozle, no en otros productos.
