// Подбор JVM-аргументов под объём памяти и версию игры
function jvmArgs(ramGb, version) {
  const heap = [`-Xms${Math.min(2, ramGb)}G`, `-Xmx${ramGb}G`]
  // Версии 26.x работают на Java 25, где ZGC уже зрелый; на малой куче выгоднее G1
  const zgc = ramGb >= 8 && parseInt(version, 10) >= 26
  return zgc
    ? [...heap, '-XX:+UseZGC']
    : [...heap, '-XX:+UseG1GC', '-XX:MaxGCPauseMillis=50',
       '-XX:+UnlockExperimentalVMOptions', '-XX:G1NewSizePercent=20']
}
module.exports = { jvmArgs }
