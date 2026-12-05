// Assinaturas da API pública do S Pen Remote SDK (developer.samsung.com), só para
// compilar e rodar testes quando o .aar real não está em app/libs.
// Nunca entra no APK (compileOnly).
plugins { `java-library` }
java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}
