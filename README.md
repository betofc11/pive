# Pive - Tu Estilo de Vida Inteligente

**Pive** es una app para iOS, Android y web que te ayuda a seguir tu nutrición y tu entrenamiento. Usa IA (Google Gemini) para leer tus planes, analizar tus comidas y darte consejos según lo que llevas en el día.

## 🚀 Características

- **Dashboard diario**: macros y calorías del día frente a tus metas, tus comidas y un consejo de IA sobre tu próxima comida. Puedes moverte entre días para ver o registrar fechas pasadas.
- **Tiempos de comida**: cada comida tiene su tiempo (desayuno, almuerzo, meriendas, cena o snack), sugerido por la hora y la cantidad, y lo puedes cambiar al registrar o después. Lo que te queda del día se reparte entre los tiempos que te faltan. Los tiempos salen de tu plan, o los personalizas en el perfil ("Mis comidas del día").
- **Consejo con tu plan como base**: Pive recomienda una opción de tu plan para la próxima comida y, si hace falta, le agrega un complemento o te reduce una porción, con cantidades calculadas en código. Lo registras con un toque ("Registrar así").
- **Chat con Pive**: desde la tarjeta del consejo le preguntas lo que quieras ("Comí fuera", "¿Qué ceno?", "Me falta proteína"). Pive estima lo que comiste, te deja la comida lista para registrar con un botón (en el tiempo que elijas) y te ajusta lo que sigue con tu plan. Nunca registra nada solo. Recuerda lo importante que le cuentas (alergias, gustos, horarios), y lo ves y editas en tu perfil.
- **Planes y límites**: cada plan (beta, free, premium) tiene un límite de mensajes del chat y de análisis con IA por día. La app te avisa cuando te quedan pocos y cuándo se reinician.
- **Registro de comidas con IA**: saca una foto del plato, describe lo que comiste ("2 huevos revueltos y una tostada") o combina ambas. La IA propone los ingredientes con los macros de cada uno y dice lo que supuso, y tú los corriges antes de guardar. Si solo cambias una cantidad, los macros se recalculan en la app, sin volver a llamar a la IA. También hay entrada manual y comidas frecuentes.
- **Plan nutricional**: sube tu plan (imagen, PDF o texto) y la IA extrae las metas de macros, los tiempos de comida con sus opciones (con macros por ingrediente), los intercambios y las restricciones. Registras una opción del plan con un toque.
- **Composición corporal**: peso, % de grasa y masa muscular con gráficas de evolución. Se pueden cargar a mano o desde la foto/PDF de un reporte (con la fecha del reporte, si la trae).
- **Récords de fuerza**: tus máximos organizados por grupo muscular.
- **Coach**: sube tu rutina y la IA la organiza en días y ejercicios, con nombres en español y una búsqueda en YouTube por ejercicio, más una sesión de entrenamiento activa para ir marcando lo que haces.
- **Apple Health** (solo en la app nativa de iOS; en la PWA no existe): guarda tus comidas y métricas corporales, y lee peso, % de grasa, masa magra y entrenamientos (con la distancia al correr). De los entrenamientos solo importa las carreras a tu historial: la primera vez con el botón "Importar actividad" del perfil y después al abrir la app.

## 🛠️ Stack

| Capa | Tecnología |
|---|---|
| App | [Expo](https://expo.dev/) SDK 54 · React Native 0.81 (New Architecture) · React 19 · TypeScript |
| Navegación | [Expo Router](https://docs.expo.dev/router/introduction/) (rutas por archivos, typed routes, React Compiler) |
| Auth y datos | [Firebase](https://firebase.google.com/) Auth (email/contraseña y Google) + Firestore |
| IA | Cloud Functions v2 (Node 22) + [Gemini](https://ai.google.dev/) 3.5 Flash-Lite / 3.8 Flash (`@google/genai`) |
| UI | `react-native-svg` (gráficas), `lucide-react-native` (iconos), Epilogue + Plus Jakarta Sans |
| Salud | `react-native-health` (Apple HealthKit) |
| Web | Export estático de Expo, desplegado en [Vercel](https://vercel.com/) |

## 📂 Estructura

```
pive/
├── app/                      # Rutas (Expo Router)
│   ├── _layout.tsx           # Layout raíz: fuentes, AuthProvider, redirección al login (o desde él)
│   ├── auth.tsx              # Login y registro
│   ├── profile.tsx           # Perfil (modal)
│   ├── chat.tsx              # Chat con Pive (modal; también se abre con la URL /chat)
│   └── (tabs)/               # Pestañas: Pive (index), Plan, Stats, Coach
│       └── _layout.tsx       # Tab bar, botón "+" y contexto con la fecha seleccionada
├── src/
│   ├── components/           # Diálogos (FoodDialog, RecordDialog, BodyCompositionDialog…) y tarjetas;
│   │                         #   chat/ tiene los mensajes, el campo y las tarjetas de propuesta
│   ├── hooks/                # useAuth (usuario + perfil en tiempo real), useGoogleSignIn
│   ├── services/             # geminiService (llama a las Cloud Functions), healthKitService
│   ├── lib/                  # Utilidades de fechas/formato y Alert multiplataforma
│   ├── firebase.ts           # Inicialización de Firebase (+ firebase.web.ts para web)
│   ├── theme.ts              # Colores, fuentes y espaciados
│   └── types.ts              # Modelos de datos
├── functions/                # Cloud Functions con Gemini (lo único que se despliega a Firebase)
│   ├── src/shared/           # TypeScript puro que usan la app y las Functions: macros, tiempos de comida,
│   │                         #   ingredientes, ejercicios, fechas, memoria, ubicación y los contratos (api.ts)
│   ├── src/ai/               # Cliente de Gemini, bloques de prompt, esquemas e instrucciones de cada tarea
│   ├── src/endpoints/        # Un archivo por endpoint (index.ts solo los re-exporta)
│   ├── src/chat/             # Chat: sesiones, herramientas del modelo (tools.ts), el ciclo de herramientas y Firestore
│   ├── src/memory/           # Memoria en el servidor: lectura con limpieza y consolidación de una conversación
│   ├── src/limits.ts         # Límites por plan: leer el plan y contar el uso en una transacción
│   ├── src/location/         # Validar coordenadas y leer la respuesta de Geocoding
│   ├── src/usage.ts          # Registro de tokens y costo por usuario
│   └── evals/                # Evals de calidad de la IA (se corren a mano, con tu key)
├── firestore.rules           # Reglas de seguridad de Firestore
├── firestore.indexes.json    # Índices compuestos de Firestore
├── firebase-applet-config.json  # Config pública del cliente de Firebase
├── app.json                  # Config de Expo (bundle IDs, plugins, permisos de HealthKit)
└── vercel.json               # Rewrites de la versión web
```

Los archivos `*.web.ts` son la versión web de un módulo: el bundler elige solo la variante correcta según la plataforma (por ejemplo, HealthKit no existe en web y el login de Google usa un popup).

### Datos en Firestore

Todo cuelga de `users/{uid}`, y las reglas solo dejan a cada usuario leer y escribir lo suyo:

- `users/{uid}`: perfil, metas de macros, plan nutricional, rutina, sesión activa, zona horaria (`timeZone`), ubicación (`location`: solo ciudad, región y país, nunca coordenadas) y, si los personalizaste, tus tiempos de comida (`dayStructure`).
- `coach/memory`: lo que Pive sabe de ti (alergias, gustos, horarios…). Lo ves, editas y borras en el perfil, en "Lo que Pive sabe de ti"; las restricciones del plan entran solas al subirlo, y lo que cuentas en el chat, al consolidar cada conversación.
- `coachSessions/{id}`: las conversaciones con Pive (mensajes, propuestas de comida, resumen y estado de la consolidación). El usuario las lee; solo las escriben las Cloud Functions.
- `private/entitlements`: el plan del usuario (`tier`, `source`, `since`, `expiresAt`). Sin documento, el plan es `beta`. Solo lo escribe el servidor (o tú, a mano en la consola): `users/{uid}` no sirve para esto porque su dueño puede escribir cualquier campo.
- `dailyLogs/{YYYY-MM-DD}`: comidas (con su tiempo, `slot`) y macros del día, los tiempos que confirmaste no comer (`skippedSlots`) y el último consejo con su propuesta (se borran solos a los 90 días con el TTL de `expireAt`).
- `strengthRecords`, `bodyMetricsHistory`, `savedMeals`.
- `usage/{YYYY-MM-DD}`: tokens y costo estimado de la IA por función y por día, y en `limits` lo que se usó de cada límite (mensajes del chat, análisis). Los límites mensuales cuentan en `usage/{YYYY-MM}`. Solo lo escriben las Cloud Functions; el usuario lo puede leer.

### Cloud Functions

Todas, menos `consolidarMemoria` (programada), son HTTP `POST` y exigen el ID token de Firebase (`Authorization: Bearer …`). Si Gemini responde 429 (límite de uso) o 503 (modelo saturado), reintentan hasta 3 veces antes de devolver el error. Los tipos exactos de cada respuesta están en `functions/src/shared/api.ts`.

| Función | Qué hace | Modelo |
|---|---|---|
| `obtenerConsejoPive` | Consejo sobre la próxima comida. Recibe `{ localDate, localTime }`, lee el perfil y el log del día en Firestore, y responde `{ advice, slot, proposal }`: el texto, el tiempo del que habla y la comida exacta para "Registrar así" (o `null`) | `gemini-3.5-flash-lite` |
| `chatPive` | Un mensaje del chat. Recibe `{ message, localDate, localTime, sessionId?, quickAction? }` y responde `{ sessionId, reply, proposals, remainingToday }`. Sigue la sesión de hoy si tuvo mensajes en las últimas 6 h (si no, abre otra con el consejo como primer mensaje), arma el contexto del día como el consejo y deja que el modelo use herramientas (`functions/src/chat/tools.ts`): el resumen de un día, las opciones del plan, estimar una comida, proponer una opción del plan o cualquier otra comida para registrar, y el entrenamiento. Las propuestas suman sus macros en código. Pasados 10 turnos, los más viejos se resumen. Cuenta contra el límite diario de mensajes (429 `limit_reached`) | el del plan (`gemini-3.5-flash-lite`) |
| `chatPiveAccion` | Lo que la app no puede escribir en la sesión: 👍/👎 en una respuesta (`action: 'feedback'`) o una propuesta registrada o descartada (`action: 'proposal'`) | — |
| `consolidarMemoria` | Programada cada 30 minutos: pasa a la memoria lo que el usuario contó en las conversaciones con 30 min sin mensajes. Cada sesión se reclama en una transacción, así que se consolida una sola vez; `chatPive` hace lo mismo con la sesión anterior al abrir una nueva, por si acaso | `gemini-3.5-flash-lite` |
| `analizarImagenComida` | Comida desde foto, descripción o ambas → nombre, ingredientes con sus macros, total, supuestos y `mentionedSlot` (el tiempo de comida, solo si el usuario lo dijo) | `gemini-3.5-flash-lite` |
| `calcularMacrosIngredientes` | Macros de una lista de ingredientes → totales y desglose. Solo manda a la IA los que no traen macros | `gemini-3.5-flash-lite` |
| `analizarPlanNutricional` | Estructura un plan nutricional (imagen, PDF o texto): metas, tiempos (`slot`), opciones con macros por ingrediente, intercambios, equivalencias y restricciones | `gemini-3.8-flash` |
| `analizarComposicionCorporal` | Extrae peso, % grasa, masa muscular y la fecha del reporte (`measuredAt`) | `gemini-3.8-flash` |
| `analizarPlanEntrenamiento` | Estructura una rutina en días y bloques (fuerza, carrera y movilidad), con nombres canónicos en español y grupos musculares de una lista fija. Cada día repite sus ejercicios de fuerza en `exercises`, para las versiones de la app anteriores a la fase 4 | `gemini-3.8-flash` |
| `generarPlanEntrenamiento` | Arma una semana tipo desde el formulario del generador: `{ strengthGoal?, runGoal?, daysPerWeek, gymMinutes?, gymExperience?, runVolume?, easyPace?, notes? }` (al menos un objetivo; todavía acepta el formulario anterior) → `{ name, days, rationale }`. Suma las lesiones, el horario y el equipo de la memoria, y la mejor marca por ejercicio. Es una vista previa: la app la guarda solo si el usuario quiere. Cuenta contra las rutinas del mes (429 `limit_reached`) | `gemini-3.8-flash` |
| `resolverUbicacion` | Coordenadas redondeadas `{ lat, lng }` → `{ city, region, country, countryCode }` con la API de Geocoding de Google, o 404 si no hay lugar. El servidor vuelve a redondear a 2 decimales y nunca registra coordenadas. Usa el secreto `GEOCODING_API_KEY`. **Apagado por ahora:** el código existe, pero no se exporta en `functions/src/index.ts` (ver "Pendiente para más adelante" en `docs/plans/pive-coach/README.md`) | — |

- **Los números los calcula el código:** el total de una comida es la suma de sus ingredientes, y el de una opción del plan, la de los suyos. Los presupuestos por tiempo de comida, el ajuste de las opciones del plan y sus complementos salen de `functions/src/shared/meals/`. Toda respuesta de la IA se valida y se normaliza antes de devolverla.
- **Memoria y ubicación en el consejo y el chat:** si la memoria está activa, entra al contexto (junto con la ubicación, que por ahora está apagada con `LOCATION_ENABLED` en `src/lib/location.ts`), y sus alimentos evitados nunca salen como complementos. Al leerla se borran los hechos vencidos (limpieza sin IA). Lo dicho en el chat se consolida con `consolidarMemoria`.
- **Límites por plan** (`functions/src/shared/limits.ts`, los mismos números en la app y en el servidor):

  | Plan | Mensajes del chat por día | Análisis por día | Rutinas por mes | Hechos en la memoria |
  |---|---|---|---|---|
  | `beta` (por defecto) | 50 | 40 | 10 | 40 |
  | `free` | 10 | 15 | 1 | 20 |
  | `premium` | 100 | 80 | 20 | 60 |

  Un análisis es una foto o descripción de comida, un plan nutricional, un reporte de composición corporal o una rutina. Al pasarse, la función responde 429 `{ code: 'limit_reached', feature, resetAt }` y la app lo muestra con amabilidad (`LimitReachedError`). Las rutinas generadas con `generarPlanEntrenamiento` cuentan aparte, por mes. El conteo usa la fecha local del usuario, salvo que se aleje más de un día de la del servidor.
- **Prompts:** las instrucciones van en `systemInstruction` y los datos en `contents`. Los bloques comunes (`PIVE_CORE`, `NUTRITION_RULES`, `TRAINING_RULES`) están en `functions/src/ai/prompts/`.
- **Registro de uso:** cada llamada a Gemini suma sus tokens (de entrada, cacheados, de salida y de *thinking*) y un costo estimado en `users/{uid}/usage/{YYYY-MM-DD}`. La fecha es la local del usuario (`localDate`, que la app manda en cada llamada). Si el registro falla, la respuesta sale igual. Los precios están en `MODEL_PRICES` (`functions/src/usageCost.ts`): verifícalos en la [página oficial de precios](https://ai.google.dev/gemini-api/docs/pricing).

## 📦 Desarrollo local

1. **Instalar dependencias**
   ```bash
   npm install
   npm install --prefix functions
   ```

2. **Variables de entorno**: copia `.env.example` a `.env` y completa los client IDs de Google. Solo hacen falta para el login con Google en iOS/Android.

3. **Levantar las Cloud Functions en local**: en desarrollo (`__DEV__`) la app llama al emulador de Functions (`localhost:5001`, o `10.0.2.2:5001` desde el emulador de Android), así que las funciones de IA necesitan el emulador corriendo. Crea `functions/.secret.local` con tu key de [Google AI Studio](https://aistudio.google.com/apikey):
   ```bash
   echo "GEMINI_API_KEY=tu_api_key" > functions/.secret.local
   echo "GEOCODING_API_KEY=tu_api_key_de_geocoding" >> functions/.secret.local   # solo si activas la ubicación (hoy está apagada)
   npm run --prefix functions serve   # requiere la CLI de Firebase: npm i -g firebase-tools
   ```
   Auth y Firestore apuntan siempre al proyecto real de Firebase.

4. **Arrancar la app**
   ```bash
   npm run web       # navegador
   npm run ios       # build nativa en simulador/dispositivo (requiere Xcode)
   npm run android   # build nativa (requiere Android Studio)
   ```
   La app usa módulos nativos (Google Sign-In, Apple Health), así que en **Expo Go** esas funciones no están disponibles. Para probarlas usa `npm run ios` / `npm run android`.

5. **Lint y tipos**
   ```bash
   npm run lint
   npx tsc --noEmit                 # la app (incluye lo que importa de functions/src/shared)
   npx tsc --noEmit -p functions    # las Cloud Functions
   ```

6. **Tests** (Jest con `jest-expo`)
   ```bash
   npm test                 # unitarios: utilidades de la app, código compartido (functions/src/shared) y lógica pura de las Functions
   npm run test:emulator    # integración: transacciones, registro de uso y reglas de Firestore, contra los emuladores
   ```
   - Los tests corren en la zona horaria `America/New_York` (`jest.global-setup.js`), así que los casos de "fecha local vs UTC" y de horario de verano se prueban de verdad en cualquier máquina.
   - `test:emulator` levanta los emuladores de Firestore y Auth (requiere **Java 25**: `firebase-tools` ya no acepta versiones anteriores) con el proyecto de prueba `demo-pive`, que nunca toca datos reales. Usa la misma base y las mismas `firestore.rules` que producción.
   - GitHub Actions (`.github/workflows/ci.yml`) corre lint, tipos y ambos tipos de tests en cada PR y en cada push a `main`.

7. **Evals de IA** (opcional, con tu key; cuestan un poco): `npm run --prefix functions eval:food`. Más detalles en [`functions/evals/README.md`](functions/evals/README.md).

## 🚢 Despliegue

- **Web**: Vercel despliega cada push a `main` y crea una preview por cada PR.
- **Cloud Functions**:
  ```bash
  npx firebase-tools functions:secrets:set GEMINI_API_KEY      # solo la primera vez o para rotar la key
  # npx firebase-tools functions:secrets:set GEOCODING_API_KEY  # solo al activar la ubicación (hoy está apagada)
  npm run deploy:functions
  ```
  Si un cambio toca a la vez una función y la app, **despliega primero las funciones**: así la app nueva nunca llama a una versión vieja de la API.
- **Reglas de Firestore**: `firestore.rules` es la fuente de verdad y se publica en la base de datos de la app (la que figura en `firebase.json`):
  ```bash
  npm run deploy:rules
  ```
  Esto **reemplaza** las reglas que haya en la consola. Si alguna vez las editas ahí, copia el cambio a `firestore.rules` para no perderlo en el próximo deploy. Un `firebase deploy` sin `--only` también las publica.
- **Índices de Firestore**: `firestore.indexes.json` tiene los índices compuestos (hoy, el de `coachSessions` que usa `consolidarMemoria`). Se publican en la misma base:
  ```bash
  npm run deploy:indexes
  ```
  Si en la consola hay índices que no están en el archivo, el CLI pregunta si los borra: responde que no y cópialos al archivo. Un índice nuevo tarda unos minutos en construirse; mientras tanto, la consulta que lo usa falla.
- **Función programada**: `consolidarMemoria` corre con Cloud Scheduler. El primer deploy activa la API si hace falta; después revisa en la consola de Google Cloud (Cloud Scheduler) que el job exista y corra cada 30 minutos.
- **Plan de un usuario**: sin documento, todos son `beta`. Para cambiar a alguien, crea a mano `users/{uid}/private/entitlements` en la consola con `{ tier: 'free' | 'premium', source: 'manual', since: <ms> }` (y `expiresAt` en ms si debe vencer).
- **iOS / Android**: las apps instaladas no cambian hasta que generes y publiques una build nueva.
