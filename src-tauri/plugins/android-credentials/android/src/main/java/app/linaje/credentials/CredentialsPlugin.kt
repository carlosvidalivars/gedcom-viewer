package app.linaje.credentials

import android.app.Activity
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.security.KeyStore
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

@InvokeArg
class CredentialArgs {
    lateinit var account: String
    var token: String? = null
}

@TauriPlugin
class CredentialsPlugin(private val activity: Activity) : Plugin(activity) {
    private val keyAlias = "app.linaje.viewer.github.v1"
    private val algorithm = "AES/GCM/NoPadding"
    private val accountPattern = Regex("[a-z0-9_.-]{1,100}/[a-z0-9_.-]{1,100}")
    private val storeLock = Any()

    @Command
    fun available(invoke: Invoke) {
        invoke.resolve(JSObject().put("available", Build.VERSION.SDK_INT >= 23))
    }

    @Command
    fun read(invoke: Invoke) = process(invoke) { args, file ->
        if (!file.baseFile.exists()) return@process JSObject()
        val data = file.readFully()
        require(data.size in 29..1052)
        val cipher = Cipher.getInstance(algorithm)
        cipher.init(Cipher.DECRYPT_MODE, key(false), GCMParameterSpec(128, data, 0, 12))
        cipher.updateAAD(args.account.toByteArray(Charsets.UTF_8))
        JSObject().put("token", cipher.doFinal(data, 12, data.size - 12).toString(Charsets.UTF_8))
    }

    @Command
    fun write(invoke: Invoke) = process(invoke) { args, file ->
        val token = requireNotNull(args.token)
        require(token.length in 1..1024 && token.all { it in '!'..'~' })
        val cipher = Cipher.getInstance(algorithm)
        cipher.init(Cipher.ENCRYPT_MODE, key(true))
        require(cipher.iv.size == 12)
        cipher.updateAAD(args.account.toByteArray(Charsets.UTF_8))
        val encrypted = cipher.iv + cipher.doFinal(token.toByteArray(Charsets.UTF_8))
        val stream = file.startWrite()
        try {
            stream.write(encrypted)
            file.finishWrite(stream)
        } catch (e: Exception) {
            file.failWrite(stream)
            throw e
        }
        JSObject()
    }

    @Command
    fun delete(invoke: Invoke) = process(invoke) { _, file ->
        file.delete()
        check(!file.baseFile.exists())
        JSObject()
    }

    private fun process(invoke: Invoke, action: (CredentialArgs, AtomicFile) -> JSObject) {
        try {
            check(Build.VERSION.SDK_INT >= 23)
            val args = invoke.parseArgs(CredentialArgs::class.java)
            require(accountPattern.matches(args.account))
            val prefix = MessageDigest.getInstance("SHA-256")
                .digest(args.account.toByteArray(Charsets.UTF_8))
                .joinToString("") { "%02x".format(it) }
            val file = AtomicFile(File(activity.noBackupFilesDir, "github-token-$prefix"))
            invoke.resolve(synchronized(storeLock) { action(args, file) })
        } catch (_: Exception) {
            invoke.reject("No se pudo acceder a la credencial de GitHub.")
        }
    }

    private fun key(create: Boolean): SecretKey {
        val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (keyStore.getKey(keyAlias, null) as? SecretKey)?.let { return it }
        check(create)
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(KeyGenParameterSpec.Builder(keyAlias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build())
            generateKey()
        }
    }
}
