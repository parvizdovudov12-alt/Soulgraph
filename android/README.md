# Soulgraph для Android

Это Trusted Web Activity (TWA): небольшое Android-приложение, которое открывает [https://soulgraph.ru](https://soulgraph.ru) на весь экран. Сайт уже работает как PWA, поэтому TWA подходит лучше отдельной WebView-обёртки: обновления сайта сразу видны в приложении, APK остаётся маленьким, а после Digital Asset Links пропадает адресная строка браузера.

Пакет: `ru.soulgraph.app`  
Имя: `Soulgraph`

## Что нужно для сборки

- JDK 17 или новее
- Android SDK с `platforms;android-36` и `build-tools;35.0.0`
- Переменные `JAVA_HOME` и `ANDROID_HOME`

Пример установки SDK:

```bash
export JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64
export ANDROID_HOME="$HOME/android-sdk"
yes | "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" --licenses
"$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" "platform-tools" "platforms;android-36" "build-tools;35.0.0" "build-tools;36.0.0"
```

## Debug-сборка

```bash
cd android
./build.sh debug
```

Скрипт собирает debug APK, подписанный стандартным debug-ключом Android, и копирует его в `downloads/soulgraph.apk`. Этот файл сервер отдаёт по `/downloads/soulgraph.apk`. Бинарник в git не коммитится.

## Release-сборка

Keystore и пароли в репозиторий не кладутся. Скрипт читает их только из переменных окружения:

```bash
export ANDROID_KEYSTORE_PATH=/secure/soulgraph-release.keystore
export ANDROID_KEYSTORE_PASSWORD='...'
export ANDROID_KEY_ALIAS='soulgraph'
export ANDROID_KEY_PASSWORD='...'

cd android
./build.sh release
```

Создать release keystore (один раз, хранить вне git):

```bash
keytool -genkeypair -v \
  -keystore soulgraph-release.keystore \
  -alias soulgraph \
  -keyalg RSA \
  -keysize 2048 \
  -validity 10000
```

Отпечаток SHA-256 для Digital Asset Links:

```bash
keytool -list -v -keystore "$ANDROID_KEYSTORE_PATH" -alias "$ANDROID_KEY_ALIAS"
```

Скопируйте значение `SHA256:` в серверную переменную `ANDROID_CERT_SHA256`. Можно указать несколько отпечатков через запятую, например debug и release.

## Сервер

После выкладки APK на VPS:

1. Положите файл в каталог `DOWNLOADS_DIR` (по умолчанию `./downloads`) под именем `soulgraph.apk`.
2. По желанию положите рядом `soulgraph.apk.json` с `{"version":"1.0.0"}`.
3. Задайте `ANDROID_CERT_SHA256`.
4. Перезапустите Node-процесс.

Полезные адреса:

- `/downloads/soulgraph.apk` — скачивание APK
- `/downloads/android.json` — доступность, версия и размер
- `/.well-known/assetlinks.json` — связь сайта с приложением

Если APK нет, кнопка на главной показывает «Скоро», а прямой запрос файла возвращает JSON 404, а не HTML главной страницы.

## Проверка TWA

1. Установите APK на телефон с Chrome.
2. Убедитесь, что `https://soulgraph.ru/.well-known/assetlinks.json` содержит пакет `ru.soulgraph.app` и SHA-256 сертификата, которым подписан именно этот APK.
3. Откройте приложение. Если связь подтверждена, сайт открывается без адресной строки.
