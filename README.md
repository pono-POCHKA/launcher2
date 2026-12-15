# Red Launcher

Нужен Node.js 22.12 или новее.

    npm install
    npm run dev    # запуск в режиме разработки
    npm test       # проверка подбора JVM-аргументов
    npm run dist   # установщик .exe в папке release/

Иконка: положите build/icon.ico (256x256), electron-builder подхватит её сам.

## Автообновление
1. Проверьте версию и GitHub-репозиторий в `package.json`.
2. PowerShell: `$env:GH_TOKEN="<token>"; npm run release`
3. Опубликуйте созданный релиз в `pono-POCHKA/launcher2`.
Установленные копии найдут релиз при запуске и раз в 4 часа.

## Запуск Minecraft
Нажмите «Играть», чтобы лаунчер загрузил необходимые библиотеки и ресурсы, установил Java Runtime для выбранной версии и запустил Minecraft в офлайн-режиме под указанным ником. Для сетевой авторизации Microsoft потребуется отдельная интеграция.

## Моды и ресурспаки
Файлы лежат в `%APPDATA%/red-launcher/instances/<версия>-<загрузчик>/mods` и `/resourcepacks`.
При запуске игры используйте эту папку как gameDirectory. В `electron/http.cjs` замените контакт в User-Agent (требование Modrinth).
