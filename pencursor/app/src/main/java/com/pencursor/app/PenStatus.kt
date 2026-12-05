package com.pencursor.app

/** Estado da conexão com a S Pen, compartilhado entre o serviço e a tela. Só na main thread. */
object PenStatus {
    enum class State(val label: Int) {
        SERVICE_OFF(R.string.st_service_off),
        SDK_MISSING(R.string.st_sdk_missing),
        CONNECTING(R.string.st_connecting),
        CONNECTED(R.string.st_connected),
        UNSUPPORTED(R.string.st_unsupported),
        FAILED(R.string.st_failed),
        DISCONNECTED(R.string.st_disconnected),
    }

    var state = State.SERVICE_OFF
        set(value) {
            if (field == value) return
            field = value
            listeners.toList().forEach { it(value) }
        }

    val listeners = mutableListOf<(State) -> Unit>()
}
