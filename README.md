# Red Launcher

Нужен Node.js 22.12 или новее.

    npm install
    npm run dev    # запуск в режиме разработки
    npm test       # тесты запуска Minecraft, статусов, конфигов и загрузок
    npm run dist   # установщик .exe в папке release/

Иконка: положите build/icon.ico (256x256), electron-builder подхватит её сам.

## Автообновление
1. Проверьте версию и GitHub-репозиторий в `package.json`.
2. PowerShell: `$env:GH_TOKEN="<token>"; npm run release`
3. Опубликуйте созданный релиз в `pono-POCHKA/launcher2`.
Установленные копии найдут релиз при запуске и раз в 4 часа.

## Автоматические статусы друзей
В настройках укажите HTTPS URL сервера presence (для локальной разработки разрешён HTTP на localhost). Лаунчер отправляет POST heartbeat каждые 18 секунд с `username`, `status`, `detail`, ISO-временем `lastSeen` и `ttlMs: 40000`; GET того же URL получает повторяющиеся параметры `friends=<ник>` и должен вернуть `{ "presence": [{ "username": "...", "status": "online|playing|offline", "detail": "...", "lastSeen": "..." }] }`. Сервер должен считать пользователя офлайн после 40 секунд без heartbeat. Клиент также проверяет `lastSeen` и немедленно отображает устаревшие статусы как офлайн, а при штатном завершении отправляет `offline`. Heartbeat работает в Electron main process и не зависит от сворачивания окна; принудительное завершение покрывается серверным TTL.

Сервер presence в проект не входит: без общего доступного endpoint синхронизация между компьютерами невозможна, поэтому друзья отображаются офлайн. Не принимайте никнейм из heartbeat как подтверждённую личность без аутентификации на стороне сервера.

## Запуск Minecraft
Нажмите «Играть», чтобы лаунчер загрузил необходимые библиотеки и ресурсы, установил Java Runtime для выбранной версии и запустил Minecraft под указанным ником или подключённым Microsoft-аккаунтом. Для Microsoft OAuth нужен Client ID собственного публичного приложения, настроенного для личных аккаунтов и Xbox/Minecraft scopes; пароль лаунчер не запрашивает.

## Моды и ресурспаки
Данные лаунчера и профили по умолчанию хранятся отдельно от установки приложения в `%APPDATA%\\.bibil_aClient`; папка игры профиля — `instances\\profiles\\<profile-id>`. Здесь остаются `options.txt`, `servers.dat`, `saves`, `resourcepacks`, `shaderpacks`, `screenshots`, `config` и данные клиента. При первом запуске лаунчер копирует данные из прежнего Electron `userData` и старых version/loader папок, не перезаписывая существующие файлы; исходники миграции не удаляются. Пользовательская game directory вне папки установки остаётся на выбранном месте. Папка внутри установки приложения переносится в постоянную директорию профиля.

Minecraft runtime, библиотеки и версии хранятся отдельно в `%APPDATA%\\.bibil_aClient\\minecraft`. Проверка SHA-1 ремонтирует только базовый клиентский JAR, не читает и не изменяет настройки и миры профиля. Установщик и `electron-updater` заменяют файлы приложения, а не `%APPDATA%\\.bibil_aClient`. В `electron/http.cjs` замените контакт в User-Agent (требование Modrinth).

Импорт из другого клиента находится во вкладке «Профили» в разделе «Игровые профили» → «Импорт из другого клиента». Можно выбрать `.minecraft`, папку инстанса Prism/Modrinth или корень лаунчера; лаунчер найдёт вложенную папку игры, покажет размеры категорий и перенесёт только выбранные моды, конфиги, настройки, ресурс-паки и шейдеры. Существующие файлы пропускаются или заменяются с резервной копией внутри профиля. Конфиги RED LAUNCHER и служебные конфиги защищены от автоматической перезаписи.

## Minecraft client core и Fabric-мод
Текущий лаунчер — Electron/React; `electron/main.cjs` связывает IPC, запуск Minecraft, Modrinth-контент и обновления, а `electron/minecraft.cjs` управляет установкой Java и процессом игры. UI хранит launcher-настройки в `localStorage`, а установленные моды и ресурспаки разделены по экземплярам игры.

`client-core/` содержит EventBus, ModuleManager, ConfigManager, KeybindManager, Mod Menu service и менеджеры HUD-layout/presets. Игровой адаптер `minecraft-client/` нацелен на Fabric Loader для Minecraft 1.21.11. Правый Shift открывает Mod Menu; HUD Editor сохраняет координаты, стиль и пресеты, а JSON-профили импортируются/экспортируются в конфигурацию.

Этап 3 добавляет клиентские CPS/keystrokes, combo по локальной анимации получения урона, дистанцию до цели, размеры её hitbox, hit/cooldown-индикаторы, броню, эффекты и счётчики инвентаря, UHC-информацию, TNT fuse, оценку изменения скорости, zoom (удерживать C), FOV, gamma до ванильного максимума, данные блока/chunk, предупреждение о низком здоровье, локальный death log и уведомление о новых игроках в загруженном списке. Каждый пункт зарегистрирован только при наличии соответствующей логики.

Ограничения: hitboxes выводятся размерами в HUD, не мировым wireframe; combo/hit indicator используют локальный hurt-аниматор, а velocity delta не изолирует knockback от прыжка/гравитации; Fullbright ограничен ванильной gamma и не раскрывает скрытые блоки. Hit Color, custom crosshair, sprint/sneak toggle, freelook/perspective/snaplook и рендер-зависимые motion blur, погода/время/туман/свет, частицы, модели/анимации, block outline, chunk borders, hurt camera, menu blur, saturation, nametag/tablist и custom sky пока не зарегистрированы: для них нужны отдельные проверенные renderer/camera hooks, а некоторые требуют серверных данных.

Этап 4 добавляет в Performance категории Mod Menu: FPS/Rendering/Particle/Chunk Loading/Memory optimizers, Dynamic FPS, entity-distance culling, Reduced Animations/Particles, четыре сохраняемых графических пресета и HUD Frame Time, FPS Graph и JVM RAM. Пресеты меняют поддерживаемые ванильные настройки рендера; performance pack в разделе «Моды» включает Sodium, Sodium Extra, Lithium, FerriteCore, ImmediatelyFast, EntityCulling, Iris и ModernFix с обязательными зависимостями.

Ограничения производительности: Entity Culling внутри клиента ограничивает дальность отображения сущностей, но не делает occlusion-culling за блоками; для него предлагается совместимая Modrinth-версия EntityCulling. Memory Optimizer уменьшает дальность чанков и mipmap, но не меняет максимальный heap JVM и не вызывает принудительный GC. Dynamic FPS срабатывает при потере фокуса/сворачивании окна. График измеряет локальное время кадра; бенчмарки и обещания прироста FPS не проводились. Сведения CPU/GPU и доступной системной памяти отображаются локально на вкладке FPS лаунчера; телеметрия не отправляется. Для каждого скачивания Modrinth проверяются версия Minecraft и loader по метаданным версии; Quilt допускается только при явном совпадении. Конфликты Modrinth-версий и обязательные зависимости проверяются до скачивания; неизвестные сторонние JAR без распознаваемых метаданных нельзя полностью проверить автоматически.

Сборка мода и тесты core (JDK 21+):

    .\minecraft-client\gradlew.bat -p .\minecraft-client build
    powershell -ExecutionPolicy Bypass -File .\client-core\build.ps1

Готовый Fabric JAR: `minecraft-client/build/libs/red-launcher-client-1.0.4.jar`. Он предназначен для Fabric 1.21.11; другие версии Minecraft и загрузчики требуют отдельных проверенных адаптеров.

JAR независимой core-библиотеки создаётся в `client-core\build\libs\red-launcher-client-core.jar`.

Проверки лаунчера и Modrinth-инсталлятора:

    npm test
    npx vite build

Этап 5 добавляет World, Utility и SkyBlock: сохранение waypoint по серверу/локальному миру и измерению, экран CRUD и расстояние, миникарту по map colors только загруженных чанков с waypoint-маркерами, направление, биом, WAILA/block coordinates, время/погоду, death coordinates, item tracking и поиск по локальному инвентарю/открытому контейнеру. Utility включает stopwatch, server/team/resource-pack информацию, session/death/player counters и сохранённые Auto Text / Quick Messages; отправка выполняется только по явному действию пользователя или назначенному хоткею. SkyBlock Preset включает поддержанные HUD, inventory search, enchantment/potion counters, storage preview, Spirit Leap count и scoreboard statistics; парсер читает только scoreboard и tab list, переданные клиенту.

Ограничения этапа 5: миникарта не загружает чанки и не является глобальной картой; сервер/мир и измерение waypoint определяются по доступному локальному адресу/имени мира. SkyBlock-парсер не использует API и не может получить скрытые purse/битсы/пати/данные данжа, если сервер их не передаёт; `SkyBlock Statistics` показывает доступные строки scoreboard. Auto Text не отправляет сообщения автоматически. World backups/restore, screenshot manager, Discord RPC, chat heads/emojis/peek, pack organizer, Better Sounds, tab editing, loadout/equipment hotkeys, terminal GUI, BetterMap и серверные SkyBlock-операции не зарегистрированы: для них нет безопасной общей реализации без дополнительных UI/hooks, протокола сервера или подтверждения совместимого API.

Этап 6 добавляет локальный `Cosmetics`-экран с 3D-превью текущей модели игрока и turntable-анимацией. Skin Changer принимает PNG 64×64, Cape/Cloaks и Custom Wings — PNG 64×32; файлы копируются в `config/redlauncher/cosmetics/`, выбор и переключатели сохраняются в профиле. Fabric mixin меняет skin/cape/elytra asset только для локального игрока и использует vanilla player render layers. Elytra-текстура отображается при надетой vanilla elytra.

В `Social` есть локальные Friends и Block Lists, статусы `online`/`playing` по tab list и загруженным player entities текущего соединения, свой статус клиента и join/leave notifications для сохранённых друзей. Никакой presence-телеметрии не отправляется. Friend requests, межсерверная presence и приватность сервера требуют общего сервиса/API; локальный block list скрывает уведомления, но не блокирует серверный чат или игрока. Discord RPC и голосовой чат/PTT/каналы/mute не реализованы: в проекте нет проверенной voice-библиотеки, совместимого сервера или Discord IPC-конфигурации; собственный аудиопротокол не добавлялся.

Replay Manager пишет локальные entity snapshots каждые 4 client ticks (5 Гц): позиция/поворот игрока и до 128 ближайших доступных entities на кадр. Лимиты — 5 минут на клип, 500 MiB суммарного хранилища и 256 MiB распакованных данных при чтении. Viewer поддерживает play/pause, seek по timeline и скорость 0.25×, 0.5×, 1×, 2×, 4×; визуализация — локальный top-down entity view. Это не packet capture и не реконструкция блоков/мира; free camera и FFmpeg video export не реализованы, даже если FFmpeg установлен.

Этап 7 добавляет Modrinth-поиск и управление модами, ресурспаками и шейдерами, импорт локальных loader-JAR и `.mrpack`, профили установок, настройки Java/JVM, JSON-конфиги, проверку клиентского Minecraft JAR и официальный Microsoft device-code OAuth. Для Fabric/Forge/NeoForge запускатор подготавливает версию загрузчика; Quilt-запуск не включён, пока установщик и совместимость не подтверждены. Modpack-импорт ограничен архивом 100 MiB, 4000 файлами и 2 GiB содержимого; пути проверяются, скачиваемые файлы — по хэшу и HTTPS. Импорт локального JAR проверяет метаданные загрузчика, но не может надёжно подтвердить все зависимости и диапазон версии игры.

Профили и настройки версий/серверов хранятся в `launcher-config.json`; профильный пресет синхронизируется в `config/redlauncher/launcher-profile.json` и применяется Fabric-клиентом. Серверный пресет автоматически включает профильные модули при входе на совпадающий адрес и восстанавливает прежнее состояние при выходе. Настройки версий автоматически применяются к активному профилю при выборе версии. Проверка целостности пока проверяет SHA-1 базового клиентского JAR, а не все библиотеки и assets. OAuth требует Client ID, который владелец должен настроить самостоятельно; вход не проверялся с реальным аккаунтом.
