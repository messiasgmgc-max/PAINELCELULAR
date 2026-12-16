package com.applebatch.activator.batch

import com.applebatch.activator.model.ActivationResultCode
import com.applebatch.activator.model.BatchActivationProgress
import com.applebatch.activator.model.NativeLogLevel
import com.applebatch.activator.nativebridge.AppleNativeBridge
import com.applebatch.activator.usb.AppleUsbService
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit

/**
 * Orquestra workers paralelos assíncronos (1 worker isolado por UDID) para ativação
 * em lote no Hub USB-C energizado, limitando a concorrência simultânea para evitar
 * saturação de largura de banda USB 2.0 High-Speed em hubs passivos/compartilhados
 * ou rate-limit transitório em albert.apple.com.
 */
class BatchActivationCoordinator(
    private val scope: CoroutineScope,
    private val maxConcurrentWorkers: Int = 8
) {
    private val _progress = MutableStateFlow(BatchActivationProgress())
    val progress: StateFlow<BatchActivationProgress> = _progress.asStateFlow()

    private var activeBatchJob: Job? = null

    fun startBatchActivation(service: AppleUsbService, targetUdids: List<String>) {
        if (activeBatchJob?.isActive == true || targetUdids.isEmpty()) return

        activeBatchJob = scope.launch(Dispatchers.IO) {
            val semaphore = Semaphore(maxConcurrentWorkers)

            _progress.value = BatchActivationProgress(
                isRunning = true,
                totalTargets = targetUdids.size
            )

            AppleNativeBridge.emitAppLog(
                NativeLogLevel.INFO,
                "Batch",
                "=== INICIANDO ATIVAÇÃO EM LOTE: ${targetUdids.size} iPhone(s) (workers=$maxConcurrentWorkers) ==="
            )

            coroutineScope {
                targetUdids.map { udid ->
                    async {
                        semaphore.withPermit {
                            val result = service.activateSingleDevice(udid)
                            _progress.update { p ->
                                p.copy(
                                    completedCount = p.completedCount + 1,
                                    successCount = p.successCount + if (
                                        result == ActivationResultCode.OK ||
                                        result == ActivationResultCode.ALREADY_ACTIVATED
                                    ) 1 else 0,
                                    lockedCount = p.lockedCount + if (
                                        result == ActivationResultCode.ACTIVATION_LOCKED
                                    ) 1 else 0,
                                    failedCount = p.failedCount + if (
                                        result != ActivationResultCode.OK &&
                                        result != ActivationResultCode.ALREADY_ACTIVATED &&
                                        result != ActivationResultCode.ACTIVATION_LOCKED
                                    ) 1 else 0
                                )
                            }
                            udid to result
                        }
                    }
                }.awaitAll()
            }

            val summary = _progress.value
            _progress.update { it.copy(isRunning = false) }
            AppleNativeBridge.emitAppLog(
                NativeLogLevel.SUCCESS,
                "Batch",
                "=== LOTE FINALIZADO: ${summary.successCount} ativado(s) | " +
                    "${summary.lockedCount} bloqueado(s) iCloud/MDM | " +
                    "${summary.failedCount} erro(s) ==="
            )
        }
    }

    fun cancelBatch() {
        activeBatchJob?.cancel()
        activeBatchJob = null
        _progress.update { it.copy(isRunning = false) }
        AppleNativeBridge.emitAppLog(
            NativeLogLevel.WARN,
            "Batch",
            "Ativação em lote cancelada pelo operador."
        )
    }
}
