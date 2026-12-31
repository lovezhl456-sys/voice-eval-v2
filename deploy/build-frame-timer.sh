#!/bin/sh
# 只在本机 macOS 构建时使用已有工具链。普通 Maven 包、容器与其他系统使用 Java 等待。
set -eu
cd "$(dirname "$0")/.."
[ "$(uname -s)" = Darwin ] || exit 0
if ! xcrun --find clang >/dev/null 2>&1; then
  echo '未找到本机 clang，本次构建使用 Java 固定帧时钟。'
  exit 0
fi
jdk=${JAVA_HOME:-$(/usr/libexec/java_home -v 21)}
case "$(uname -m)" in
  arm64) arch=aarch64 ;;
  x86_64) arch=x86_64 ;;
  *) echo '未匹配本机平台，使用 Java 等待。'; exit 0 ;;
esac
dir=backend/target/frame-clock/frame-clock
mkdir -p "$dir"
lib=voice-frame-$arch.dylib
xcrun clang -std=c11 -O2 -Wall -Wextra -Wno-unused-parameter -Werror -dynamiclib -fvisibility=hidden \
    -I"$jdk/include" -I"$jdk/include/darwin" -Wl,-install_name,@rpath/"$lib" \
    backend/src/main/native/darwin/frame_timer.c -o "$dir/$lib"
shasum -a 256 "$dir/$lib" | cut -d ' ' -f 1 > "$dir/$lib.sha256"
echo "$lib $(cat "$dir/$lib.sha256")"
