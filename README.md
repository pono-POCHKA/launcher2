# Red Launcher

Нужен Node.js 22.12 или новее.

    npm install
    npm run dev    # запуск в режиме разработки
    npm test       # проверка подбора JVM-аргументов
    npm run dist   # установщик .exe в папке dist/

Иконка: положите build/icon.ico (256x256), electron-builder подхватит её сам.

## Автообновление
1. В package.json замените pono-POCHKA на свой аккаунт, репозиторий pono-POCHKA/launcher2.
2. Поднимите "version" в package.json (например, 0.1.1).
3. PowerShell: `$env:GH_TOKEN="токен с правом repo"; npm run release`
4. Откройте черновик релиза на GitHub и нажмите Publish.
Установленные копии найдут релиз при запуске и раз в 4 часа.

## Моды и ресурспаки
Файлы лежат в `%APPDATA%/red-launcher/instances/<версия>-<загрузчик>/mods` и `/resourcepacks`.
При запуске игры используйте эту папку как gameDirectory. В `electron/http.cjs` замените контакт в User-Agent (требование Modrinth).
